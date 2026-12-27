import { parseBacklog } from './backlog.ts'
import type { Adr } from './issue-body.ts'
import type { Issue } from './plan.ts'

export const ADRS = new Map<string, Adr>([
  ['0003', { title: 'Monorepo', url: 'https://example.com/0003.md' }],
])
export const ADR_IDS = new Set(ADRS.keys())

const YAML = `
version: 1
labels:
  - { name: "type:epic", color: "5319E7", description: "Epic" }
  - { name: "type:task", color: "1D76DB", description: "Task" }
  - { name: "tooling", color: "C5DEF5", description: "Tooling" }
epics:
  - key: E0
    title: "Repo"
    labels: [tooling]
    depends_on: []
    adrs: ["0003"]
    goal: "Get started."
    exit_criteria: ["It works"]
    tasks:
      - key: E0-01
        title: "First"
        labels: [tooling] # E0-01
        size: S
        depends_on: [] # E0-01
        acceptance: ["One", "Two"]
      - key: E0-02
        title: "Second"
        labels: [tooling]
        size: M
        depends_on: [E0-01] # E0-02
        tests: [unit]
        acceptance: ["Three"]
  - key: E1
    title: "Platform"
    labels: [tooling]
    depends_on: [E0] # E1
    adrs: []
    goal: "Deploy."
    exit_criteria: ["It's up"]
    open_questions: ["Which region?"]
    tasks: []
`

/** A small valid backlog, with some of its text replaced. */
export function backlogYaml(changes: Record<string, string> = {}): string {
  return Object.entries(changes).reduce((yaml, [from, to]) => {
    if (!yaml.includes(from)) {
      throw new Error(`The fixture doesn't contain: ${from}`)
    }

    return yaml.replace(from, to)
  }, YAML)
}

export const backlog = (changes?: Record<string, string>) =>
  parseBacklog(backlogYaml(changes), ADR_IDS)

/** The issues GitHub has when it matches the backlog. */
export function syncedIssues(): Issue[] {
  const common = { isOpen: true, parent: undefined, size: undefined }

  return [
    {
      ...common,
      id: 'id-1',
      number: 1,
      title: 'E0: Repo',
      labels: ['type:epic', 'tooling'],
      body: `## Goal

Get started.

## Exit criteria

- [ ] It works

## Dependencies

None

## ADRs

- [0003 Monorepo](https://example.com/0003.md)

<!-- backlog:E0 -->`,
    },
    {
      ...common,
      id: 'id-2',
      number: 2,
      title: 'E1: Platform',
      labels: ['type:epic', 'tooling'],
      body: `## Goal

Deploy.

## Exit criteria

- [ ] It's up

## Dependencies

#1

## ADRs

None

## Open questions

- Which region?

<!-- backlog:E1 -->`,
    },
    {
      ...common,
      id: 'id-3',
      number: 3,
      title: 'First',
      labels: ['type:task', 'tooling'],
      parent: 1,
      size: 'S',
      body: `## Acceptance criteria

- [ ] One
- [ ] Two

## Test layers

No automated tests

## Dependencies

None

<!-- backlog:E0-01 -->`,
    },
    {
      ...common,
      id: 'id-4',
      number: 4,
      title: 'Second',
      labels: ['type:task', 'tooling'],
      parent: 1,
      size: 'M',
      body: `## Acceptance criteria

- [ ] Three

## Test layers

unit

## Dependencies

#3

<!-- backlog:E0-02 -->`,
    },
  ]
}
