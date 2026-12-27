import { describe, expect, it } from 'vitest'
import { ADRS, backlog, syncedIssues } from './fixtures.ts'
import { type Issue, planSync } from './plan.ts'

const { labels } = backlog()

/** The synced issues, with changes to the one for task E0-01. */
function withTask(change: (issue: Issue) => Partial<Issue>): Issue[] {
  return syncedIssues().map((issue) =>
    issue.number === 3 ? { ...issue, ...change(issue) } : issue,
  )
}

function changesFor(issues: Issue[], yamlChanges?: Record<string, string>) {
  const { updates } = planSync(backlog(yamlChanges), ADRS, { labels, issues })

  return Object.fromEntries(updates.map(({ key, changes }) => [key, changes]))
}

describe('planSync', () => {
  it('should plan nothing when GitHub matches the backlog', () => {
    expect(
      planSync(backlog(), ADRS, { labels, issues: syncedIssues() }),
    ).toEqual({ labels: [], creates: [], updates: [], unknown: [] })
  })

  it('should create everything in an empty repo, epics first', () => {
    const plan = planSync(backlog(), ADRS, { labels: [], issues: [] })

    expect(plan.labels).toHaveLength(3)
    expect(plan.creates.map(({ key }) => key)).toEqual([
      'E0',
      'E1',
      'E0-01',
      'E0-02',
    ])
  })

  it('should save a label only when it is new or different', () => {
    const [epic, task, tooling] = labels
    const existing = [
      { ...epic, color: epic?.color.toLowerCase() },
      { ...task, description: 'Old' },
    ] as typeof labels
    const plan = planSync(backlog(), ADRS, {
      labels: existing,
      issues: syncedIssues(),
    })

    expect(plan.labels).toEqual([task, tooling])
  })

  it('should show what changed in the text', () => {
    expect(
      changesFor(syncedIssues(), { '"One"': '"Uno"', '"First"': '"Primero"' }),
    ).toEqual({
      'E0-01': ['title: First → Primero', '- - [ ] One', '+ - [ ] Uno'],
    })
  })

  it('should notice a change of order', () => {
    const changes = { '["One", "Two"]': '["Two", "One"]' }

    expect(changesFor(syncedIssues(), changes)).toEqual({
      'E0-01': ['body: order or spacing'],
    })
  })

  it('should fix a missing parent and size', () => {
    const issues = withTask(() => ({ parent: undefined, size: undefined }))

    expect(changesFor(issues)).toEqual({
      'E0-01': ['parent: E0', 'size: none → S'],
    })
  })

  it('should replace backlog labels but keep other labels', () => {
    const issues = withTask(() => ({
      labels: ['type:epic', 'tooling', 'help wanted'],
    }))

    expect(changesFor(issues)).toEqual({
      'E0-01': ['- label type:epic', '+ label type:task'],
    })
  })

  it('should ignore ticked boxes and Windows line endings', () => {
    const issues = withTask(({ body }) => ({
      body: body.replace('[ ] One', '[x] One').replaceAll('\n', '\r\n'),
    }))

    expect(changesFor(issues)).toEqual({})
  })

  it('should leave closed issues alone', () => {
    const issues = withTask(() => ({ isOpen: false, title: 'Old' }))
    const plan = planSync(backlog(), ADRS, { labels, issues })

    expect(plan.updates).toEqual([])
    expect(plan.creates).toEqual([])
  })

  it('should only mention issues that are no longer in the backlog', () => {
    const issues = syncedIssues()
    const removed = {
      ...withTask(() => ({}))[2],
      number: 9,
      body: '<!-- backlog:E0-09 -->',
    } as Issue
    const plan = planSync(backlog(), ADRS, {
      labels,
      issues: [...issues, removed],
    })

    expect(plan).toMatchObject({
      updates: [],
      unknown: [{ key: 'E0-09', number: 9 }],
    })
  })

  it('should ignore issues that did not come from the backlog', () => {
    const other = { ...syncedIssues()[0], number: 9, body: 'A bug' } as Issue
    const plan = planSync(backlog(), ADRS, {
      labels,
      issues: [...syncedIssues(), other],
    })

    expect(plan.unknown).toEqual([])
  })

  it('should reject two issues with the same key', () => {
    const copy = { ...syncedIssues()[0], number: 9 } as Issue

    expect(() =>
      planSync(backlog(), ADRS, { labels, issues: [...syncedIssues(), copy] }),
    ).toThrow('#1 and #9 are both marked as E0')
  })
})
