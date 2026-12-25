// Shared by CDK and local-bus, so queues are the same locally and in AWS.

import type { AppName } from './subscriptions.ts'

/** Events and commands have separate queues, so one can't hold up the other. */
export type QueueKind = 'events' | 'commands'

export interface QueueNames {
  queue: string
  deadLetterQueue: string
}

/** How many times a message is received before it moves to the DLQ. */
export const MAX_RECEIVE_COUNT = 5

export function queueNames(
  env: string,
  app: AppName,
  kind: QueueKind,
): QueueNames {
  const queue = `shop-${env}-${app}-${kind}`

  return { queue, deadLetterQueue: `${queue}-dlq` }
}
