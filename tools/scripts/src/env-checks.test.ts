import { describe, expect, it } from 'vitest'
import { checkEnv, type Machine } from './env-checks.ts'

const NOT_INSTALLED = { ok: false, isInstalled: false, stdout: '', stderr: '' }
const SSO_ARN =
  'arn:aws:sts::111122223333:assumed-role/AWSReservedSSO_Admin_abc/me'

const files: Record<string, string> = {
  '.nvmrc': '24\n',
  'package.json': '{ "packageManager": "pnpm@12.30.1" }',
}

/** What each command prints on a machine where everything is set up. */
const healthy: Record<string, string> = {
  'pnpm --version': '12.30.1\n',
  'docker info': '27.5.1\n',
  'docker compose version': '2.32.4-desktop.1\n',
  'docker compose config': JSON.stringify({
    services: { postgres: { ports: [{ published: '5432' }] }, other: {} },
  }),
  'docker compose ps': '',
  'aws --version': 'aws-cli/2.44.8 Python/3.15.3',
  'aws configure get region': 'eu-west-1\n',
  'aws sts': JSON.stringify({ Account: '111122223333', Arn: SSO_ARN }),
  'aws cloudformation': '{}',
  'stripe --version': 'stripe version 1.40.9',
  'stripe whoami': '',
  'gh --version': 'gh version 2.108.0 (2026-12-16)',
  'gh auth status': '',
}

interface Changes {
  /** Different output for a command. */
  prints?: Record<string, string>
  /** Commands that fail, with what they print to stderr. */
  fails?: Record<string, string>
  notInstalled?: string[]
  portsInUse?: number[]
  env?: Machine['env']
  nodeVersion?: string
}

function machineWith({
  prints = {},
  fails = {},
  notInstalled = [],
  portsInUse = [],
  env = {},
  nodeVersion = 'v24.21.0',
}: Changes = {}) {
  const commands: string[] = []
  const machine: Machine = {
    nodeVersion,
    env,
    async run(...parts) {
      const line = parts.join(' ')
      const find = (outputs: Record<string, string>) =>
        Object.entries(outputs).find(([start]) => line.startsWith(start))?.[1]
      const stderr = find(fails)
      const stdout = find(prints) ?? find(healthy)

      commands.push(line)

      if (notInstalled.includes(parts[0])) {
        return NOT_INSTALLED
      }

      if (stderr !== undefined) {
        return { ok: false, isInstalled: true, stdout: '', stderr }
      }

      if (stdout === undefined) {
        throw new Error(`Unexpected command: ${line}`)
      }

      return { ok: true, isInstalled: true, stdout, stderr: '' }
    },
    async readFile(path) {
      return files[path] ?? ''
    },
    async isPortInUse(port) {
      return portsInUse.includes(port)
    },
  }

  return { machine, commands }
}

async function check(name: string, changes: Changes) {
  const results = await checkEnv(machineWith(changes).machine)

  return results.find((result) => result.name === name)
}

describe('checkEnv', () => {
  it('should pass every check when everything is set up', async () => {
    const results = await checkEnv(machineWith().machine)

    expect(results.map(({ name, status }) => `${name}: ${status}`)).toEqual([
      'Node: pass',
      'pnpm: pass',
      'Docker: pass',
      'Docker Compose: pass',
      'Ports: pass',
      'AWS CLI: pass',
      'AWS region: pass',
      'AWS login: pass',
      'CDK bootstrap: pass',
      'Stripe CLI: pass',
      'Stripe login: pass',
      'GitHub CLI: pass',
      'GitHub login: pass',
    ])
  })

  it('should run no AWS commands when AWS is skipped', async () => {
    const { machine, commands } = machineWith({ notInstalled: ['aws'] })
    const results = await checkEnv(machine, { skipAws: true })

    expect(results.filter(({ status }) => status === 'skip')).toHaveLength(4)
    expect(results.filter(({ status }) => status === 'fail')).toEqual([])
    expect(commands.filter((line) => line.startsWith('aws'))).toEqual([])
  })

  it.each<[string, string, Changes, string]>([
    ['a different Node', 'Node', { nodeVersion: 'v22.1.0' }, 'nvm install 24'],
    [
      'a different pnpm',
      'pnpm',
      { prints: { 'pnpm --version': '11.0.0' } },
      'pnpm self-update 12.30.1',
    ],
    [
      'no Docker',
      'Docker',
      { notInstalled: ['docker'] },
      'brew install --cask docker-desktop',
    ],
    [
      'Docker not running',
      'Docker',
      { fails: { 'docker info': 'Cannot connect' } },
      'open -a Docker',
    ],
    [
      'an old Docker Compose',
      'Docker Compose',
      { prints: { 'docker compose version': '1.29.2' } },
      'brew upgrade --cask docker-desktop',
    ],
    ['a port in use', 'Ports', { portsInUse: [5432] }, 'lsof -nP -iTCP:5432'],
    ['no AWS CLI', 'AWS CLI', { notInstalled: ['aws'] }, 'brew install awscli'],
    [
      'an old AWS CLI',
      'AWS CLI',
      { prints: { 'aws --version': 'aws-cli/1.32.0' } },
      'brew upgrade awscli',
    ],
    [
      'the wrong region in the AWS config',
      'AWS region',
      { prints: { 'aws configure get region': 'us-east-1' } },
      'aws configure set region eu-west-1',
    ],
    [
      'the wrong region in the environment',
      'AWS region',
      { env: { AWS_REGION: 'us-east-1' } },
      'export AWS_REGION=eu-west-1',
    ],
    [
      'no AWS credentials',
      'AWS login',
      { fails: { 'aws sts': 'Unable to locate credentials.' } },
      'aws configure sso',
    ],
    [
      'an expired AWS session',
      'AWS login',
      {
        fails: { 'aws sts': 'The SSO session has expired' },
        env: { AWS_PROFILE: 'shop' },
      },
      'aws sso login --profile shop',
    ],
    [
      'AWS access keys instead of SSO',
      'AWS login',
      {
        prints: { 'aws sts': '{"Account":"1","Arn":"arn:aws:iam::1:user/me"}' },
      },
      'aws configure sso',
    ],
    [
      'an account without CDK',
      'CDK bootstrap',
      { fails: { 'aws cloudformation': 'Stack CDKToolkit does not exist' } },
      'pnpm aws:bootstrap',
    ],
    [
      'no Stripe CLI',
      'Stripe CLI',
      { notInstalled: ['stripe'] },
      'brew install stripe/stripe-cli/stripe',
    ],
    [
      'Stripe logged out',
      'Stripe login',
      { fails: { 'stripe whoami': '' } },
      'stripe login',
    ],
    [
      'no GitHub CLI',
      'GitHub CLI',
      { notInstalled: ['gh'] },
      'brew install gh',
    ],
    [
      'GitHub logged out',
      'GitHub login',
      { fails: { 'gh auth status': '' } },
      'gh auth login',
    ],
  ])('should print how to fix %s', async (_, name, changes, fix) => {
    expect(await check(name, changes)).toMatchObject({
      status: 'fail',
      fix: expect.stringContaining(fix),
    })
  })

  it('should allow a port that our own container is using', async () => {
    const result = await check('Ports', {
      portsInUse: [5432],
      prints: { 'docker compose ps': 'postgres\n' },
    })

    expect(result?.status).toBe('pass')
  })

  it('should let the environment override the AWS config region', async () => {
    const result = await check('AWS region', {
      env: { AWS_REGION: 'eu-west-1' },
      prints: { 'aws configure get region': 'us-east-1' },
    })

    expect(result?.status).toBe('pass')
  })

  it('should show which AWS account is in use', async () => {
    const result = await check('AWS login', { env: { AWS_PROFILE: 'shop' } })

    expect(result?.detail).toBe('account 111122223333, profile shop')
  })

  it.each([
    ['CDK bootstrap', { fails: { 'aws sts': 'expired' } }],
    ['AWS login', { notInstalled: ['aws'] }],
    ['Ports', { notInstalled: ['docker'] }],
    ['Stripe login', { notInstalled: ['stripe'] }],
  ])(
    'should skip %s when it depends on a failed check',
    async (name, changes) => {
      expect((await check(name, changes))?.status).toBe('skip')
    },
  )
})
