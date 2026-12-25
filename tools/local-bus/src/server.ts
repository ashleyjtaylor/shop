import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http'
import { text } from 'node:stream/consumers'
import { SendMessageCommand, type SQSClient } from '@aws-sdk/client-sqs'
import { EntryError, type PutEventsEntry, toEvent } from './events.ts'
import { matchingQueues, type Route } from './queues.ts'

const MAX_ENTRIES = 10

interface BusOptions {
  sqs: SQSClient
  routes: Route[]
  log?: (message: string) => void
}

type EntryResult =
  { EventId: string } | { ErrorCode: string; ErrorMessage: string }

/** An HTTP server that answers `PutEvents` the way EventBridge does. */
export function createBus({
  sqs,
  routes,
  log = console.log,
}: BusOptions): Server {
  return createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      log(`Request failed: ${messageOf(error)}`)
      reply(response, 500, {
        __type: 'InternalException',
        message: messageOf(error),
      })
    })
  })

  async function handle(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const body = await text(request)

    if (request.headers['x-amz-target'] !== 'AWSEvents.PutEvents') {
      return reply(response, 400, {
        __type: 'UnknownOperationException',
        message: 'local-bus only supports PutEvents',
      })
    }

    const entries = parseEntries(body)

    if (!entries) {
      return reply(response, 400, {
        __type: 'ValidationException',
        message: `Entries must be a list of 1 to ${MAX_ENTRIES} events`,
      })
    }

    const results = await Promise.all(entries.map(publish))

    reply(response, 200, {
      FailedEntryCount: results.filter((result) => 'ErrorCode' in result)
        .length,
      Entries: results,
    })
  }

  async function publish(entry: PutEventsEntry): Promise<EntryResult> {
    const name = `${entry.Source} ${entry.DetailType}`

    try {
      const event = toEvent(entry)
      const queueUrls = matchingQueues(routes, event)

      await Promise.all(
        queueUrls.map((QueueUrl) =>
          sqs.send(
            new SendMessageCommand({
              QueueUrl,
              MessageBody: JSON.stringify(event),
            }),
          ),
        ),
      )

      log(
        `${name} → ${queueUrls.map(queueName).join(', ') || 'no subscribers'}`,
      )

      return { EventId: event.id }
    } catch (error) {
      log(`${name} failed: ${messageOf(error)}`)

      return {
        ErrorCode: error instanceof EntryError ? error.code : 'InternalFailure',
        ErrorMessage: messageOf(error),
      }
    }
  }
}

function parseEntries(body: string): PutEventsEntry[] | undefined {
  let entries: unknown

  try {
    entries = JSON.parse(body)?.Entries
  } catch {
    return undefined
  }

  const isValid =
    Array.isArray(entries) &&
    entries.length > 0 &&
    entries.length <= MAX_ENTRIES &&
    entries.every((entry) => typeof entry === 'object' && entry !== null)

  return isValid ? (entries as PutEventsEntry[]) : undefined
}

function reply(response: ServerResponse, status: number, body: object): void {
  response.writeHead(status, { 'Content-Type': 'application/x-amz-json-1.1' })
  response.end(JSON.stringify(body))
}

function queueName(url: string): string {
  return url.slice(url.lastIndexOf('/') + 1)
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
