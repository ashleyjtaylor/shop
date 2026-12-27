// `pnpm check:env`: checks this machine has everything the repo needs (ADR 0015).
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { connect } from 'node:net'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { type CommandResult, checkEnv, type Machine } from './env-checks.ts'

const ROOT = join(import.meta.dirname, '../../..')
const COMMAND_TIMEOUT_MS = 20_000
const SYMBOLS = { pass: '✓', fail: '✗', skip: '-' }

const machine: Machine = {
  nodeVersion: process.version,
  env: process.env,
  run,
  readFile: (path) => readFile(join(ROOT, path), 'utf8'),
  isPortInUse,
}

const { values } = parseArgs({
  options: { 'skip-aws': { type: 'boolean', default: false } },
})
const results = await checkEnv(machine, { skipAws: values['skip-aws'] })
const failures = results.filter(({ status }) => status === 'fail')
const width = Math.max(...results.map(({ name }) => name.length))

for (const result of results) {
  const { name, status, detail } = result

  console.log(`${SYMBOLS[status]} ${name.padEnd(width)}  ${detail}`)

  if (result.status === 'fail') {
    console.log(`  ${' '.repeat(width)}  Fix: ${result.fix}`)
  }
}

if (failures.length > 0) {
  console.log(`\n${failures.length} to fix, then run pnpm check:env again.`)
  process.exitCode = 1
} else {
  console.log('\nEverything that was checked is ready.')
}

function run(command: string, ...args: string[]): Promise<CommandResult> {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      { cwd: ROOT, timeout: COMMAND_TIMEOUT_MS },
      (error, stdout, stderr) => {
        resolve({
          ok: error === null,
          isInstalled: error?.code !== 'ENOENT',
          stdout,
          stderr,
        })
      },
    )
  })
}

// Connects rather than listens, because macOS lets two programs listen on the
// same port when one of them uses every address.
function isPortInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ port, host: '127.0.0.1' })

    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
  })
}
