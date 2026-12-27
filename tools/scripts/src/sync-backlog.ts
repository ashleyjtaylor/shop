// `pnpm sync:backlog`: makes GitHub match docs/backlog.yml (ADR 0020).
import { glob, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { parseArgs } from 'node:util'
import { applyPlan } from './backlog/apply.ts'
import { parseBacklog } from './backlog/backlog.ts'
import { createWriter, readGitHub } from './backlog/github.ts'
import type { Adr } from './backlog/issue-body.ts'
import { issuesByKey, type Plan, planSync } from './backlog/plan.ts'

const ROOT = join(import.meta.dirname, '../../..')
const ADR_URL = 'https://github.com/ashleyjtaylor/shop/blob/main/adrs'

const { values } = parseArgs({
  options: { apply: { type: 'boolean', default: false } },
})

try {
  await sync(values.apply)
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}

async function sync(shouldApply: boolean): Promise<void> {
  const adrs = await readAdrs()
  const yaml = await readFile(join(ROOT, 'docs/backlog.yml'), 'utf8')
  const backlog = parseBacklog(yaml, new Set(adrs.keys()))
  const github = await readGitHub()
  const plan = planSync(backlog, adrs, github)
  const count = plan.labels.length + plan.creates.length + plan.updates.length

  print(plan)

  if (count === 0) {
    console.log('GitHub matches the backlog.')
  } else if (shouldApply) {
    const managedLabels = new Set(backlog.labels.map(({ name }) => name))

    await applyPlan(
      plan,
      issuesByKey(github.issues),
      managedLabels,
      await createWriter(),
      console.log,
    )
  } else {
    console.log('\nNothing has been changed. To make these changes, run:')
    console.log('  pnpm sync:backlog --apply')
  }
}

async function readAdrs(): Promise<Map<string, Adr>> {
  const adrs = new Map<string, Adr>()

  for await (const file of glob('adrs/[0-9]*.md', { cwd: ROOT })) {
    const [heading = ''] = (await readFile(join(ROOT, file), 'utf8')).split(
      '\n',
    )
    const [, id, title] = /^# (\d{4})\. (.+)$/.exec(heading) ?? []

    if (id && title) {
      adrs.set(id, { title, url: `${ADR_URL}/${basename(file)}` })
    }
  }

  return adrs
}

function print({ labels, creates, updates, unknown }: Plan): void {
  for (const { name } of labels) {
    console.log(`Save label ${name}`)
  }

  for (const { key, content } of creates) {
    console.log(`Create ${key}: ${content((other) => other).title}`)
  }

  for (const { key, issue, changes } of updates) {
    console.log(`Update #${issue.number} (${key})`)

    for (const change of changes) {
      console.log(`    ${change}`)
    }
  }

  for (const { key, number } of unknown) {
    console.log(`Note: #${number} is ${key}, which isn't in the backlog.`)
  }
}
