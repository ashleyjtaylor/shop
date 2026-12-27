// Talks to GitHub through the `gh` CLI, using its login.
import { spawn } from 'node:child_process'
import { text } from 'node:stream/consumers'
import type { GitHubWriter } from './apply.ts'
import type { Label } from './backlog.ts'
import type { GitHubState, Issue } from './plan.ts'

const OWNER = 'ashleyjtaylor'
const REPO = 'shop'
const PROJECT = 1

// Anyone can open an issue on a public repo, so markers only count in issues
// written by someone we trust.
const TRUSTED = ['OWNER', 'MEMBER', 'COLLABORATOR']

interface IssueNode {
  id: string
  number: number
  title: string
  body: string
  state: 'OPEN' | 'CLOSED'
  authorAssociation: string
  labels: { nodes: { name: string }[] }
  parent: { number: number } | null
  projectItems: {
    nodes: { project: { number: number }; size: { name: string } | null }[]
  }
}

export async function readGitHub(): Promise<GitHubState> {
  const [labels, issues] = await Promise.all([readLabels(), readIssues()])

  return { labels, issues }
}

async function readLabels(): Promise<Label[]> {
  const json = await gh([
    ...['label', 'list', '--repo', `${OWNER}/${REPO}`],
    ...['--limit', '1000', '--json', 'name,color,description'],
  ])

  return JSON.parse(json)
}

async function readIssues(): Promise<Issue[]> {
  const issues: Issue[] = []
  let cursor: string | null = null

  do {
    const page: {
      repository: {
        issues: {
          nodes: IssueNode[]
          pageInfo: { hasNextPage: boolean; endCursor: string }
        }
      }
    } = await graphql(
      `query ($owner: String!, $repo: String!, $cursor: String) {
        repository(owner: $owner, name: $repo) {
          issues(first: 100, after: $cursor) {
            pageInfo { hasNextPage endCursor }
            nodes {
              id number title body state authorAssociation
              labels(first: 50) { nodes { name } }
              parent { number }
              projectItems(first: 10) {
                nodes {
                  project { number }
                  size: fieldValueByName(name: "Size") {
                    ... on ProjectV2ItemFieldSingleSelectValue { name }
                  }
                }
              }
            }
          }
        }
      }`,
      { owner: OWNER, repo: REPO, cursor },
    )
    const { nodes, pageInfo } = page.repository.issues

    issues.push(
      ...nodes
        .filter((node) => TRUSTED.includes(node.authorAssociation))
        .map(toIssue),
    )
    cursor = pageInfo.hasNextPage ? pageInfo.endCursor : null
  } while (cursor)

  return issues
}

function toIssue(node: IssueNode): Issue {
  const item = node.projectItems.nodes.find(
    ({ project }) => project.number === PROJECT,
  )

  return {
    id: node.id,
    number: node.number,
    title: node.title,
    body: node.body,
    isOpen: node.state === 'OPEN',
    labels: node.labels.nodes.map(({ name }) => name),
    parent: node.parent?.number,
    size: item?.size?.name,
  }
}

export async function createWriter(): Promise<GitHubWriter> {
  const board = await readBoard()

  return {
    async saveLabel({ name, color, description }) {
      await gh([
        ...['label', 'create', name, '--repo', `${OWNER}/${REPO}`],
        ...['--color', color, '--description', description, '--force'],
      ])
    },

    async createIssue(content) {
      const issue = await rest('POST', 'issues', content)

      return { id: issue.node_id, number: issue.number }
    },

    async updateIssue(number, content) {
      await rest('PATCH', `issues/${number}`, content)
    },

    async setParent(issueId, parentId) {
      await graphql(
        `mutation ($parentId: ID!, $issueId: ID!) {
          addSubIssue(input: {
            issueId: $parentId, subIssueId: $issueId, replaceParent: true
          }) { clientMutationId }
        }`,
        { parentId, issueId },
      )
    },

    async setSize(issueId, size) {
      const { addProjectV2ItemById: added } = await graphql<{
        addProjectV2ItemById: { item: { id: string } }
      }>(
        `mutation ($projectId: ID!, $issueId: ID!) {
          addProjectV2ItemById(input: {
            projectId: $projectId, contentId: $issueId
          }) { item { id } }
        }`,
        { projectId: board.id, issueId },
      )

      await graphql(
        `mutation ($projectId: ID!, $itemId: ID!, $fieldId: ID!, $optionId: String!) {
          updateProjectV2ItemFieldValue(input: {
            projectId: $projectId, itemId: $itemId, fieldId: $fieldId,
            value: { singleSelectOptionId: $optionId }
          }) { clientMutationId }
        }`,
        {
          projectId: board.id,
          itemId: added.item.id,
          fieldId: board.sizeFieldId,
          optionId: board.sizes.get(size),
        },
      )
    },
  }
}

async function readBoard() {
  const { user } = await graphql<{
    user: {
      projectV2: {
        id: string
        field: { id: string; options: { id: string; name: string }[] }
      }
    }
  }>(
    `query ($owner: String!, $project: Int!) {
      user(login: $owner) {
        projectV2(number: $project) {
          id
          field(name: "Size") {
            ... on ProjectV2SingleSelectField { id options { id name } }
          }
        }
      }
    }`,
    { owner: OWNER, project: PROJECT },
  )
  const { id, field } = user.projectV2

  return {
    id,
    sizeFieldId: field.id,
    sizes: new Map(field.options.map((option) => [option.name, option.id])),
  }
}

async function graphql<T>(query: string, variables: object): Promise<T> {
  const json = await gh(
    ['api', 'graphql', '--input', '-'],
    JSON.stringify({ query, variables }),
  )

  return JSON.parse(json).data
}

async function rest(
  method: 'POST' | 'PATCH',
  path: string,
  body: object,
): Promise<{ node_id: string; number: number }> {
  const json = await gh(
    [
      ...['api', '--method', method, `repos/${OWNER}/${REPO}/${path}`],
      ...['--input', '-'],
    ],
    JSON.stringify(body),
  )

  return JSON.parse(json)
}

async function gh(args: string[], input = ''): Promise<string> {
  const child = spawn('gh', args)
  const exitCode = new Promise<number | null>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', resolve)
  })

  child.stdin.end(input)

  const [code, stdout, stderr] = await Promise.all([
    exitCode,
    text(child.stdout),
    text(child.stderr),
  ])

  if (code !== 0) {
    throw new Error(`gh ${args.slice(0, 2).join(' ')} failed: ${stderr.trim()}`)
  }

  return stdout
}
