// Reads docs/backlog.yml and rejects mistakes before anything reaches GitHub.
import { parse } from 'yaml'
import { z } from 'zod'

const epicKey = z.string().regex(/^E\d+$/, "must look like 'E1'")
const taskKey = z.string().regex(/^E\d+-\d{2}$/, "must look like 'E1-01'")
const text = z.string().min(1)

const labelSchema = z.strictObject({
  name: text,
  color: z.string().regex(/^[0-9A-F]{6}$/, "must look like '0E8A16'"),
  description: z.string().max(100),
})

const taskSchema = z.strictObject({
  key: taskKey,
  title: text,
  labels: z.array(text).min(1),
  size: z.enum(['S', 'M', 'L']),
  depends_on: z.array(taskKey),
  tests: z
    .array(z.enum(['unit', 'service', 'contract', 'infra', 'frontend', 'e2e']))
    .default([]),
  acceptance: z.array(text).min(1),
})

const epicSchema = z.strictObject({
  key: epicKey,
  title: text,
  labels: z.array(text).min(1),
  depends_on: z.array(epicKey),
  adrs: z.array(z.string().regex(/^\d{4}$/, "must look like '0001'")),
  goal: text,
  exit_criteria: z.array(text).min(1),
  open_questions: z.array(text).default([]),
  tasks: z.array(taskSchema),
})

const backlogSchema = z.strictObject({
  version: z.literal(1),
  labels: z.array(labelSchema),
  epics: z.array(epicSchema),
})

export type Label = z.infer<typeof labelSchema>
export type Task = z.infer<typeof taskSchema> & { epic: string }
export type Epic = Omit<z.infer<typeof epicSchema>, 'tasks'>

export interface Backlog {
  labels: Label[]
  /** Each list has an item's dependencies before the item itself. */
  epics: Epic[]
  tasks: Task[]
}

/** Throws one error that lists every mistake it finds. */
export function parseBacklog(yaml: string, adrIds: Set<string>): Backlog {
  const parsed = backlogSchema.safeParse(parse(yaml))

  if (!parsed.success) {
    throw new Error(z.prettifyError(parsed.error))
  }

  const { labels, epics } = parsed.data
  const tasks = epics.flatMap(({ key, tasks }) =>
    tasks.map((task) => ({ ...task, epic: key })),
  )
  const labelNames = new Set(labels.map(({ name }) => name))

  const mistakes = [
    ...duplicates(labels.map(({ name }) => name)).map(
      (name) => `Label '${name}' is listed twice`,
    ),
    ...duplicates([...epics, ...tasks].map(({ key }) => key)).map(
      (key) => `${key} is used twice`,
    ),
    ...['type:epic', 'type:task']
      .filter((name) => !labelNames.has(name))
      .map((name) => `Label '${name}' is missing`),
    ...[...epics, ...tasks].flatMap(({ key, labels }) =>
      labels
        .filter((label) => !labelNames.has(label))
        .map((label) => `${key} has an unknown label '${label}'`),
    ),
    ...epics.flatMap(({ key, adrs }) =>
      adrs
        .filter((id) => !adrIds.has(id))
        .map((id) => `${key} links to ADR ${id}, which doesn't exist`),
    ),
    ...tasks
      .filter(({ key, epic }) => !key.startsWith(`${epic}-`))
      .map(({ key, epic }) => `${key} is listed under ${epic}`),
    ...unknownDependencies(epics),
    ...unknownDependencies(tasks),
  ]

  if (mistakes.length > 0) {
    throw new Error(mistakes.join('\n'))
  }

  return {
    labels,
    epics: dependenciesFirst(epics.map(({ tasks: _, ...epic }) => epic)),
    tasks: dependenciesFirst(tasks),
  }
}

interface HasDependencies {
  key: string
  depends_on: string[]
}

function duplicates(values: string[]): string[] {
  return [...new Set(values.filter((value, i) => values.indexOf(value) !== i))]
}

function unknownDependencies(items: HasDependencies[]): string[] {
  const keys = new Set(items.map(({ key }) => key))

  return items.flatMap(({ key, depends_on }) =>
    depends_on
      .filter((dependency) => !keys.has(dependency))
      .map((dependency) => `${key} depends on ${dependency}, which is unknown`),
  )
}

function dependenciesFirst<T extends HasDependencies>(items: T[]): T[] {
  const sorted: T[] = []
  let waiting = items

  while (waiting.length > 0) {
    const waitingKeys = new Set(waiting.map(({ key }) => key))
    const isReady = ({ depends_on }: T) =>
      !depends_on.some((key) => waitingKeys.has(key))
    const ready = waiting.filter(isReady)

    if (ready.length === 0) {
      throw new Error(
        `These depend on each other in a circle: ${[...waitingKeys].join(', ')}`,
      )
    }

    sorted.push(...ready)
    waiting = waiting.filter((item) => !isReady(item))
  }

  return sorted
}
