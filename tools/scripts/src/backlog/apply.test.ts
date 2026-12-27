import { describe, expect, it } from 'vitest'
import { applyPlan, type GitHubWriter } from './apply.ts'
import type { Label } from './backlog.ts'
import { ADRS, backlog, syncedIssues } from './fixtures.ts'
import { type Issue, issuesByKey, planSync } from './plan.ts'

/** A repo in memory. `failAfter` makes it stop working after some issues. */
class InMemoryGitHub implements GitHubWriter {
  labels: Label[] = []
  issues: Issue[] = []
  failAfter = Number.POSITIVE_INFINITY

  async saveLabel(label: Label) {
    this.labels = [
      ...this.labels.filter(({ name }) => name !== label.name),
      label,
    ]
  }

  async createIssue(content: {
    title: string
    body: string
    labels: string[]
  }) {
    if (this.issues.length >= this.failAfter) {
      throw new Error('GitHub is down')
    }

    const number = this.issues.length + 1
    const issue = { id: `id-${number}`, number, isOpen: true, ...content }

    this.issues.push(issue)

    return issue
  }

  async updateIssue(number: number, content: Partial<Issue>) {
    Object.assign(
      this.find((issue) => issue.number === number),
      content,
    )
  }

  async setParent(issueId: string, parentId: string) {
    const parent = this.find(({ id }) => id === parentId)

    this.find(({ id }) => id === issueId).parent = parent.number
  }

  async setSize(issueId: string, size: string) {
    this.find(({ id }) => id === issueId).size = size
  }

  private find(matches: (issue: Issue) => boolean): Issue {
    const issue = this.issues.find(matches)

    if (!issue) {
      throw new Error('No such issue')
    }

    return issue
  }
}

async function sync(github: InMemoryGitHub, changes?: Record<string, string>) {
  const wanted = backlog(changes)
  const plan = planSync(wanted, ADRS, github)

  await applyPlan(
    plan,
    issuesByKey(github.issues),
    new Set(wanted.labels.map(({ name }) => name)),
    github,
    () => {},
  )

  return plan
}

describe('applyPlan', () => {
  it('should create every issue with its parent, size and links', async () => {
    const github = new InMemoryGitHub()

    await sync(github)

    expect(github.labels).toEqual(backlog().labels)
    expect(github.issues).toEqual(syncedIssues())
  })

  it('should change nothing the second time', async () => {
    const github = new InMemoryGitHub()

    await sync(github)

    expect(await sync(github)).toEqual({
      labels: [],
      creates: [],
      updates: [],
      unknown: [],
    })
  })

  it('should finish the job when run again after a failure', async () => {
    const github = new InMemoryGitHub()

    github.failAfter = 3
    await expect(sync(github)).rejects.toThrow('GitHub is down')
    github.failAfter = Number.POSITIVE_INFINITY
    await sync(github)

    expect(github.issues).toEqual(syncedIssues())
  })

  it('should keep ticks and other labels when it updates an issue', async () => {
    const github = new InMemoryGitHub()

    await sync(github)
    await github.updateIssue(3, {
      body: github.issues[2]?.body.replace('[ ] Two', '[x] Two'),
      labels: ['type:task', 'tooling', 'help wanted'],
    })
    await sync(github, { '"One"': '"Uno"' })

    expect(github.issues[2]?.body).toContain('- [ ] Uno\n- [x] Two')
    expect(github.issues[2]?.labels).toContain('help wanted')
  })

  it('should link an existing issue to one it has just created', async () => {
    const github = new InMemoryGitHub()

    github.issues = syncedIssues().filter(({ number }) => number !== 3)
    github.issues.push({ ...(syncedIssues()[0] as Issue), number: 0, body: '' })
    await sync(github)

    const second = github.issues.find(({ title }) => title === 'Second')
    const first = github.issues.find(({ title }) => title === 'First')

    expect(second?.body).toContain(`## Dependencies\n\n#${first?.number}\n`)
  })
})
