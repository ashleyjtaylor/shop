import { describe, expect, it } from 'vitest'
import { parseBacklog } from './backlog.ts'
import { ADR_IDS, backlogYaml } from './fixtures.ts'

const keys = (items: { key: string }[]) => items.map(({ key }) => key)

describe('parseBacklog', () => {
  it('should accept a valid backlog', () => {
    const { labels, epics, tasks } = parseBacklog(backlogYaml(), ADR_IDS)

    expect(labels).toHaveLength(3)
    expect(keys(epics)).toEqual(['E0', 'E1'])
    expect(tasks.map(({ key, epic }) => [key, epic])).toEqual([
      ['E0-01', 'E0'],
      ['E0-02', 'E0'],
    ])
  })

  it('should put dependencies before the items that need them', () => {
    const yaml = backlogYaml({
      'depends_on: [] # E0-01': 'depends_on: [E0-02]',
      'depends_on: [E0-01] # E0-02': 'depends_on: []',
    })

    expect(keys(parseBacklog(yaml, ADR_IDS).tasks)).toEqual(['E0-02', 'E0-01'])
  })

  it.each([
    [
      'an unknown label',
      { 'labels: [tooling] # E0-01': 'labels: [toling]' },
      "E0-01 has an unknown label 'toling'",
    ],
    [
      'an unknown task dependency',
      { 'depends_on: [E0-01] # E0-02': 'depends_on: [E0-99]' },
      'E0-02 depends on E0-99, which is unknown',
    ],
    [
      'an unknown epic dependency',
      { 'depends_on: [E0] # E1': 'depends_on: [E9]' },
      'E1 depends on E9, which is unknown',
    ],
    ['a duplicate key', { 'key: E0-02': 'key: E0-01' }, 'E0-01 is used twice'],
    [
      'a duplicate label',
      { 'name: "type:task"': 'name: "type:epic"' },
      "Label 'type:epic' is listed twice",
    ],
    [
      'a task under the wrong epic',
      { 'key: E0-02': 'key: E1-02' },
      'E1-02 is listed under E0',
    ],
    [
      'an ADR that does not exist',
      { '["0003"]': '["0099"]' },
      "E0 links to ADR 0099, which doesn't exist",
    ],
    [
      'tasks that depend on each other',
      { 'depends_on: [] # E0-01': 'depends_on: [E0-02]' },
      'in a circle: E0-01, E0-02',
    ],
    ['a misspelled field', { 'size: M': 'sise: M' }, 'sise'],
    ['an unknown size', { 'size: M': 'size: XL' }, 'size'],
  ])('should reject %s', (_, changes, message) => {
    expect(() => parseBacklog(backlogYaml(changes), ADR_IDS)).toThrow(message)
  })

  it('should list every mistake at once', () => {
    const yaml = backlogYaml({
      'labels: [tooling] # E0-01': 'labels: [toling]',
      'depends_on: [E0] # E1': 'depends_on: [E9]',
    })

    expect(() => parseBacklog(yaml, ADR_IDS)).toThrow(/toling.*\n.*E9/)
  })
})
