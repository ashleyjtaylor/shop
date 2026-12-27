// The checks behind `pnpm check:env` (ADR 0015). They only read, never change anything.

const REGION = 'eu-west-1'

export interface CommandResult {
  /** False if the command failed or isn't installed. */
  ok: boolean
  isInstalled: boolean
  stdout: string
  stderr: string
}

/** What the checks need from the machine, so tests can replace it. */
export interface Machine {
  nodeVersion: string
  env: Record<string, string | undefined>
  run(command: string, ...args: string[]): Promise<CommandResult>
  readFile(path: string): Promise<string>
  isPortInUse(port: number): Promise<boolean>
}

type Outcome =
  | { status: 'pass'; detail: string }
  | { status: 'fail'; detail: string; fix: string }
  | { status: 'skip'; detail: string }

export type CheckResult = { name: string } & Outcome

interface Tool {
  command: string
  versionArgs?: string[]
  minMajor: number
  install: string
}

export async function checkEnv(
  machine: Machine,
  { skipAws = false } = {},
): Promise<CheckResult[]> {
  const groups = await Promise.all([
    named('Node', checkNode(machine)),
    named('pnpm', checkPnpm(machine)),
    checkDocker(machine),
    skipAws
      ? skipped(AWS_CHECKS, 'skipped with --skip-aws')
      : checkAws(machine),
    checkStripe(machine),
    checkGitHub(machine),
  ])

  return groups.flat()
}

async function checkNode({ nodeVersion, readFile }: Machine): Promise<Outcome> {
  const wanted = (await readFile('.nvmrc')).trim()

  if (major(nodeVersion) !== major(wanted)) {
    return fail(
      `${nodeVersion} is active, but this repo needs ${wanted}`,
      `nvm install ${wanted}   (or: volta install node@${wanted})`,
    )
  }

  return pass(nodeVersion)
}

async function checkPnpm({ run, readFile }: Machine): Promise<Outcome> {
  const { packageManager } = JSON.parse(await readFile('package.json'))
  const wanted = String(packageManager)
    .replace(/^pnpm@/, '')
    .split('+')[0]
  const { stdout } = await run('pnpm', '--version')
  const version = stdout.trim()

  if (version !== wanted) {
    return fail(
      `${version || 'nothing'} is active, but this repo needs ${wanted}`,
      `pnpm self-update ${wanted}`,
    )
  }

  return pass(version)
}

async function checkDocker(machine: Machine): Promise<CheckResult[]> {
  const { run } = machine
  const [docker, compose, ports] = await Promise.all([
    run('docker', 'info', '--format', '{{.ServerVersion}}'),
    checkTool(machine, {
      command: 'docker',
      versionArgs: ['compose', 'version', '--short'],
      minMajor: 2,
      install: 'brew install --cask docker-desktop',
    }),
    checkPorts(machine),
  ])

  return [
    { name: 'Docker', ...dockerOutcome(docker) },
    { name: 'Docker Compose', ...compose },
    { name: 'Ports', ...ports },
  ]
}

function dockerOutcome({ ok, isInstalled, stdout }: CommandResult): Outcome {
  if (!isInstalled) {
    return fail('not installed', 'brew install --cask docker-desktop')
  }

  if (!ok) {
    return fail('not running', 'open -a Docker')
  }

  return pass(`${stdout.trim()}, running`)
}

/** Ports come from compose.yaml. One that our own container uses is fine. */
async function checkPorts({ run, isPortInUse }: Machine): Promise<Outcome> {
  const [config, running] = await Promise.all([
    run('docker', 'compose', 'config', '--format', 'json'),
    run('docker', 'compose', 'ps', '--services', '--status', 'running'),
  ])

  if (!config.ok) {
    return skip('needs Docker Compose')
  }

  const ours = new Set(running.stdout.split('\n').map((name) => name.trim()))
  const wanted = publishedPorts(config.stdout)
  const taken: number[] = []

  for (const { service, port } of wanted) {
    if (!ours.has(service) && (await isPortInUse(port))) {
      taken.push(port)
    }
  }

  if (taken.length > 0) {
    return fail(
      `${taken.join(', ')} in use by another program`,
      `${taken.map((port) => `lsof -nP -iTCP:${port} -sTCP:LISTEN`).join(' ; ')}   (shows what to stop)`,
    )
  }

  return pass(`${wanted.map(({ port }) => port).join(', ')} available`)
}

function publishedPorts(json: string): { service: string; port: number }[] {
  const config: {
    services: Record<string, { ports?: { published?: string }[] }>
  } = JSON.parse(json)

  return Object.entries(config.services).flatMap(([service, { ports = [] }]) =>
    ports
      .filter(({ published }) => published)
      .map(({ published }) => ({ service, port: Number(published) })),
  )
}

const AWS_CHECKS = ['AWS CLI', 'AWS region', 'AWS login', 'CDK bootstrap']

async function checkAws(machine: Machine): Promise<CheckResult[]> {
  const cli = await checkTool(machine, {
    command: 'aws',
    minMajor: 2,
    install: 'brew install awscli',
  })

  if (cli.status !== 'pass') {
    return [
      { name: 'AWS CLI', ...cli },
      ...skipped(AWS_CHECKS.slice(1), 'needs the AWS CLI'),
    ]
  }

  const [region, login] = await Promise.all([
    checkRegion(machine),
    checkLogin(machine),
  ])
  const bootstrap =
    login.status === 'pass'
      ? await checkBootstrap(machine)
      : skip('needs an AWS login')

  return [
    { name: 'AWS CLI', ...cli },
    { name: 'AWS region', ...region },
    { name: 'AWS login', ...login },
    { name: 'CDK bootstrap', ...bootstrap },
  ]
}

async function checkRegion({ run, env }: Machine): Promise<Outcome> {
  const override = env.AWS_REGION ?? env.AWS_DEFAULT_REGION

  if (override) {
    return override === REGION
      ? pass(REGION)
      : fail(
          `the environment sets ${override}, but we use ${REGION}`,
          `export AWS_REGION=${REGION}`,
        )
  }

  const { stdout } = await run('aws', 'configure', 'get', 'region')
  const region = stdout.trim()

  if (region !== REGION) {
    return fail(
      `${region || 'not set'}, but we use ${REGION}`,
      `aws configure set region ${REGION}${profileFlag(env)}`,
    )
  }

  return pass(region)
}

async function checkLogin({ run, env }: Machine): Promise<Outcome> {
  const { ok, stdout, stderr } = await run(
    'aws',
    'sts',
    'get-caller-identity',
    '--output',
    'json',
  )

  if (!ok) {
    const isSetUp = !/NoCredentials|Unable to locate|could not be found/.test(
      stderr,
    )

    return isSetUp
      ? fail(lastLine(stderr), `aws sso login${profileFlag(env)}`)
      : fail('no SSO profile is set up', 'aws configure sso')
  }

  const { Account, Arn } = JSON.parse(stdout)

  if (!String(Arn).includes(':assumed-role/AWSReservedSSO_')) {
    return fail(
      `account ${Account} is using credentials that aren't from SSO`,
      'aws configure sso   (then: export AWS_PROFILE=<the new profile>)',
    )
  }

  // More than one account may be set up here, so show which one this is.
  return pass(`account ${Account}, profile ${env.AWS_PROFILE ?? 'default'}`)
}

async function checkBootstrap({ run }: Machine): Promise<Outcome> {
  const { ok, stderr } = await run(
    'aws',
    'cloudformation',
    'describe-stacks',
    '--stack-name',
    'CDKToolkit',
    '--region',
    REGION,
  )

  if (!ok) {
    return fail(
      stderr.includes('does not exist')
        ? `this account isn't bootstrapped in ${REGION}`
        : lastLine(stderr),
      'pnpm aws:bootstrap',
    )
  }

  return pass('CDKToolkit exists')
}

async function checkStripe(machine: Machine): Promise<CheckResult[]> {
  return checkToolAndLogin(
    machine,
    'Stripe',
    {
      command: 'stripe',
      minMajor: 1,
      install: 'brew install stripe/stripe-cli/stripe',
    },
    ['whoami'],
    'stripe login',
  )
}

async function checkGitHub(machine: Machine): Promise<CheckResult[]> {
  return checkToolAndLogin(
    machine,
    'GitHub',
    { command: 'gh', minMajor: 2, install: 'brew install gh' },
    ['auth', 'status'],
    'gh auth login',
  )
}

async function checkToolAndLogin(
  machine: Machine,
  name: string,
  tool: Tool,
  statusArgs: string[],
  login: string,
): Promise<CheckResult[]> {
  const [cli, status] = await Promise.all([
    checkTool(machine, tool),
    machine.run(tool.command, ...statusArgs),
  ])
  const loginName = `${name} login`

  if (cli.status !== 'pass') {
    return [
      { name: `${name} CLI`, ...cli },
      { name: loginName, ...skip(`needs the ${name} CLI`) },
    ]
  }

  return [
    { name: `${name} CLI`, ...cli },
    {
      name: loginName,
      ...(status.ok ? pass('logged in') : fail('not logged in', login)),
    },
  ]
}

async function checkTool(
  { run }: Machine,
  { command, versionArgs = ['--version'], minMajor, install }: Tool,
): Promise<Outcome> {
  const { ok, stdout, stderr } = await run(command, ...versionArgs)
  // Some tools have printed their version to stderr.
  const version = /\d+(\.\d+)+/.exec(stdout || stderr)?.[0]

  if (!ok || !version) {
    return fail('not installed', install)
  }

  if (major(version) < minMajor) {
    return fail(
      `${version} is too old, ${minMajor} or later is needed`,
      install.replace('install', 'upgrade'),
    )
  }

  return pass(version)
}

function major(version: string): number {
  return Number.parseInt(version.replace(/^v/, ''), 10)
}

function profileFlag({ AWS_PROFILE }: Machine['env']): string {
  return AWS_PROFILE ? ` --profile ${AWS_PROFILE}` : ''
}

function lastLine(text: string): string {
  return text.trim().split('\n').at(-1) || 'the command failed'
}

async function named(
  name: string,
  outcome: Promise<Outcome>,
): Promise<CheckResult[]> {
  return [{ name, ...(await outcome) }]
}

function skipped(names: string[], detail: string): CheckResult[] {
  return names.map((name) => ({ name, ...skip(detail) }))
}

function pass(detail: string): Outcome {
  return { status: 'pass', detail }
}

function fail(detail: string, fix: string): Outcome {
  return { status: 'fail', detail, fix }
}

function skip(detail: string): Outcome {
  return { status: 'skip', detail }
}
