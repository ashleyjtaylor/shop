// Works out what has to change on GitHub. It changes nothing itself.
import type { Backlog, Epic, Label, Task } from './backlog.ts'
import {
  type Adr,
  epicBody,
  keepTicks,
  keyIn,
  normalise,
  type Reference,
  taskBody,
} from './issue-body.ts'

export type Size = Task['size']

export interface Issue {
  id: string
  number: number
  title: string
  body: string
  isOpen: boolean
  labels: string[]
  parent?: number
  size?: string
}

export interface IssueContent {
  title: string
  body: string
  labels: string[]
}

/** An issue the backlog describes. */
export interface Wanted {
  key: string
  /** The key of its epic, for a task. */
  parent?: string
  size?: Size
  content(reference: Reference): IssueContent
}

export interface Update {
  key: string
  issue: Issue
  wanted: Wanted
  /** What will change, for people to read. */
  changes: string[]
}

export interface Plan {
  labels: Label[]
  creates: Wanted[]
  updates: Update[]
  /** Keys that GitHub has, but the backlog doesn't. */
  unknown: { key: string; number: number }[]
}

export interface GitHubState {
  labels: Label[]
  issues: Issue[]
}

export function planSync(
  backlog: Backlog,
  adrs: Map<string, Adr>,
  github: GitHubState,
): Plan {
  const wanted = [
    ...backlog.epics.map((epic) => wantedEpic(epic, adrs)),
    ...backlog.tasks.map(wantedTask),
  ]
  const issues = issuesByKey(github.issues)
  const reference = referenceTo(
    new Map([...issues].map(([key, { number }]) => [key, number])),
  )
  const managedLabels = new Set(backlog.labels.map(({ name }) => name))
  const wantedKeys = new Set(wanted.map(({ key }) => key))

  return {
    labels: backlog.labels.filter(
      (label) =>
        !github.labels.some((existing) => isSameLabel(existing, label)),
    ),
    creates: wanted.filter(({ key }) => !issues.has(key)),
    updates: wanted.flatMap((item) => {
      const issue = issues.get(item.key)

      // A closed issue is a record of what was done, so it's left alone.
      if (!issue?.isOpen) {
        return []
      }

      const changes = changesTo(
        issue,
        item,
        contentFor(issue, item, reference, managedLabels),
        item.parent === undefined ? undefined : issues.get(item.parent)?.number,
      )

      return changes.length > 0
        ? [{ key: item.key, issue, wanted: item, changes }]
        : []
    }),
    unknown: [...issues]
      .filter(([key]) => !wantedKeys.has(key))
      .map(([key, { number }]) => ({ key, number })),
  }
}

/** The new content of an existing issue, keeping what people added to it. */
export function contentFor(
  issue: Issue,
  wanted: Wanted,
  reference: Reference,
  managedLabels: Set<string>,
): IssueContent {
  const { title, body, labels } = wanted.content(reference)
  const ownLabels = issue.labels.filter((label) => !managedLabels.has(label))

  return {
    title,
    body: keepTicks(body, issue.body),
    labels: [...labels, ...ownLabels],
  }
}

/** Issues that don't exist yet are shown by key, such as `#(E1-01)`. */
export function referenceTo(numbers: Map<string, number>): Reference {
  return (key) => `#${numbers.get(key) ?? `(${key})`}`
}

export function issuesByKey(issues: Issue[]): Map<string, Issue> {
  const byKey = new Map<string, Issue>()

  for (const issue of issues) {
    const key = keyIn(issue.body)

    if (!key) continue

    const other = byKey.get(key)

    if (other) {
      throw new Error(
        `#${other.number} and #${issue.number} are both marked as ${key}`,
      )
    }

    byKey.set(key, issue)
  }

  return byKey
}

function wantedEpic(epic: Epic, adrs: Map<string, Adr>): Wanted {
  return {
    key: epic.key,
    content: (reference) => ({
      title: `${epic.key}: ${epic.title}`,
      body: epicBody(epic, reference, adrs),
      labels: ['type:epic', ...epic.labels],
    }),
  }
}

function wantedTask(task: Task): Wanted {
  return {
    key: task.key,
    parent: task.epic,
    size: task.size,
    content: (reference) => ({
      title: task.title,
      body: taskBody(task, reference),
      labels: ['type:task', ...task.labels],
    }),
  }
}

function changesTo(
  issue: Issue,
  { parent, size }: Wanted,
  next: IssueContent,
  parentNumber: number | undefined,
): string[] {
  const changes: string[] = []

  if (issue.title !== next.title) {
    changes.push(`title: ${issue.title} → ${next.title}`)
  }

  changes.push(
    ...difference(issue.labels, next.labels).map((name) => `- label ${name}`),
    ...difference(next.labels, issue.labels).map((name) => `+ label ${name}`),
  )

  if (parent && (parentNumber === undefined || issue.parent !== parentNumber)) {
    changes.push(`parent: ${parent}`)
  }

  if (size && issue.size !== size) {
    changes.push(`size: ${issue.size ?? 'none'} → ${size}`)
  }

  changes.push(...bodyChanges(normalise(issue.body), next.body))

  return changes
}

function bodyChanges(current: string, next: string): string[] {
  if (current === next) {
    return []
  }

  const before = current.split('\n')
  const after = next.split('\n')
  const changes = [
    ...difference(before, after).map((line) => `- ${line}`),
    ...difference(after, before).map((line) => `+ ${line}`),
  ]

  return changes.length > 0 ? changes : ['body: order or spacing']
}

function difference(from: string[], other: string[]): string[] {
  return from.filter((value) => !other.includes(value))
}

function isSameLabel(a: Label, b: Label): boolean {
  return (
    a.name === b.name &&
    a.description === b.description &&
    a.color.toUpperCase() === b.color.toUpperCase()
  )
}
