import { randomUUID } from 'node:crypto'

export const BUS_NAME = 'shop-local'

/** One entry of a `PutEvents` request. */
export interface PutEventsEntry {
  Source?: string
  DetailType?: string
  Detail?: string
  EventBusName?: string
  Resources?: string[]
  /** Seconds since 1970. */
  Time?: number
}

/** What EventBridge puts on a queue. */
export interface EventBridgeEvent {
  version: '0'
  id: string
  'detail-type': string
  source: string
  account: string
  time: string
  region: string
  resources: string[]
  detail: Record<string, unknown>
}

/** A rejected entry. The rest of the request still goes through. */
export class EntryError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

export function toEvent(entry: PutEventsEntry): EventBridgeEvent {
  const source = required(entry, 'Source')
  const detailType = required(entry, 'DetailType')
  const detail = parseDetail(required(entry, 'Detail'))

  checkBus(entry.EventBusName)

  const time = entry.Time === undefined ? new Date() : toDate(entry.Time)

  return {
    version: '0',
    id: randomUUID(),
    'detail-type': detailType,
    source,
    account: '000000000000',
    // EventBridge drops the milliseconds.
    time: time.toISOString().replace(/\.\d+Z$/, 'Z'),
    region: 'eu-west-1',
    resources: entry.Resources ?? [],
    detail,
  }
}

function required(
  entry: PutEventsEntry,
  field: 'Source' | 'DetailType' | 'Detail',
): string {
  const value = entry[field]

  if (typeof value !== 'string' || value === '') {
    throw new EntryError('InvalidArgument', `${field} is required`)
  }

  return value
}

function parseDetail(json: string): Record<string, unknown> {
  let detail: unknown

  try {
    detail = JSON.parse(json)
  } catch {
    throw new EntryError('MalformedDetail', 'Detail is not valid JSON')
  }

  if (typeof detail !== 'object' || detail === null || Array.isArray(detail)) {
    throw new EntryError('MalformedDetail', 'Detail must be a JSON object')
  }

  return detail as Record<string, unknown>
}

// Without a bus name, AWS uses the account's default bus, which none of our
// rules listen to. The event would be lost without an error, so reject it here.
function checkBus(nameOrArn: string | undefined): void {
  const name = nameOrArn?.replace(/^arn:.*:event-bus\//, '')

  if (name !== BUS_NAME) {
    throw new EntryError(
      'InvalidArgument',
      `EventBusName must be '${BUS_NAME}', but was '${nameOrArn ?? 'not set'}'`,
    )
  }
}

function toDate(seconds: number): Date {
  const date = new Date(seconds * 1000)

  if (Number.isNaN(date.getTime())) {
    throw new EntryError('InvalidArgument', 'Time is not a valid timestamp')
  }

  return date
}
