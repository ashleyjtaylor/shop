import type { Epic, Task } from './backlog.ts'

/** Turns a backlog key into an issue reference, such as `#12`. */
export type Reference = (key: string) => string

export interface Adr {
  title: string
  url: string
}

export function epicBody(
  epic: Epic,
  reference: Reference,
  adrs: Map<string, Adr>,
): string {
  const links = epic.adrs.map((id) => {
    const adr = adrs.get(id)

    return `- [${id} ${adr?.title}](${adr?.url})`
  })

  return body(epic.key, {
    Goal: epic.goal,
    'Exit criteria': checklist(epic.exit_criteria),
    Dependencies: epic.depends_on.map(reference).join(', ') || 'None',
    ADRs: links.join('\n') || 'None',
    ...(epic.open_questions.length > 0 && {
      'Open questions': epic.open_questions.map((q) => `- ${q}`).join('\n'),
    }),
  })
}

export function taskBody(task: Task, reference: Reference): string {
  return body(task.key, {
    'Acceptance criteria': checklist(task.acceptance),
    'Test layers': task.tests.join(', ') || 'No automated tests',
    Dependencies: task.depends_on.map(reference).join(', ') || 'None',
  })
}

/** Finds the backlog key hidden in an issue. This is how issues are matched. */
export function keyIn(body: string): string | undefined {
  return /<!-- backlog:(E\d+(?:-\d{2})?) -->/.exec(body)?.[1]
}

/** Ticks the boxes in `next` that are already ticked in `current`. */
export function keepTicks(next: string, current: string): string {
  const ticked = new Set(
    normalise(current)
      .split('\n')
      .filter((line) => /^- \[x\] /i.test(line))
      .map((line) => line.slice('- [x] '.length)),
  )

  return next
    .split('\n')
    .map((line) =>
      line.startsWith('- [ ] ') && ticked.has(line.slice('- [ ] '.length))
        ? line.replace('[ ]', '[x]')
        : line,
    )
    .join('\n')
}

/** GitHub's website saves Windows line endings. */
export function normalise(body: string): string {
  return body.replaceAll('\r\n', '\n').trim()
}

function body(key: string, sections: Record<string, string>): string {
  return [
    ...Object.entries(sections).map(
      ([heading, content]) => `## ${heading}\n\n${content}`,
    ),
    `<!-- backlog:${key} -->`,
  ].join('\n\n')
}

function checklist(items: string[]): string {
  return items.map((item) => `- [ ] ${item}`).join('\n')
}
