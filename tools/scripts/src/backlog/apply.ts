import type { Label } from './backlog.ts'
import {
  contentFor,
  type Issue,
  type IssueContent,
  type Plan,
  referenceTo,
  type Size,
} from './plan.ts'

/** The changes this script can make. It has no way to close or delete. */
export interface GitHubWriter {
  saveLabel(label: Label): Promise<void>
  createIssue(content: IssueContent): Promise<{ id: string; number: number }>
  updateIssue(number: number, content: IssueContent): Promise<void>
  setParent(issueId: string, parentId: string): Promise<void>
  /** Adds the issue to the board if it isn't there yet. */
  setSize(issueId: string, size: Size): Promise<void>
}

/**
 * Makes the changes in the plan. If it stops part way, running the sync again
 * picks up where it left off.
 */
export async function applyPlan(
  plan: Plan,
  existing: Map<string, Issue>,
  managedLabels: Set<string>,
  github: GitHubWriter,
  log: (message: string) => void,
): Promise<void> {
  const issues = new Map<string, { id: string; number: number }>(existing)
  const numbers = new Map([...issues].map(([key, { number }]) => [key, number]))
  const reference = referenceTo(numbers)

  for (const label of plan.labels) {
    await github.saveLabel(label)
    log(`Saved label ${label.name}`)
  }

  // In dependency order, so the issues each one refers to already exist.
  for (const { key, parent, size, content } of plan.creates) {
    const issue = await github.createIssue(content(reference))

    issues.set(key, issue)
    numbers.set(key, issue.number)
    await place(issue.id, parent, size)
    log(`Created #${issue.number} (${key})`)
  }

  for (const { key, issue, wanted } of plan.updates) {
    const { parent, size } = wanted

    await github.updateIssue(
      issue.number,
      contentFor(issue, wanted, reference, managedLabels),
    )
    await place(
      issue.id,
      parent && numbers.get(parent) !== issue.parent ? parent : undefined,
      size !== issue.size ? size : undefined,
    )
    log(`Updated #${issue.number} (${key})`)
  }

  async function place(
    id: string,
    parent: string | undefined,
    size: Size | undefined,
  ): Promise<void> {
    const parentIssue = parent && issues.get(parent)

    if (parentIssue) {
      await github.setParent(id, parentIssue.id)
    }

    if (size) {
      await github.setSize(id, size)
    }
  }
}
