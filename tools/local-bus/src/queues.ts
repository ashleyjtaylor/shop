import {
  CreateQueueCommand,
  GetQueueAttributesCommand,
  type SQSClient,
} from '@aws-sdk/client-sqs'
import {
  MAX_RECEIVE_COUNT,
  type QueueKind,
  queueNames,
} from '@shop/messaging/queues'
import type {
  AppName,
  EventPattern,
  Subscriptions,
} from '@shop/messaging/subscriptions'

/** Sends events that match any of the patterns to a queue. */
export interface Route {
  queueUrl: string
  patterns: EventPattern[]
}

/**
 * Creates each app's queues, and returns the routes to its events queue.
 * Commands need no route, because they are sent straight to the queue.
 */
export async function createQueues(
  sqs: SQSClient,
  subscriptions: Subscriptions[],
): Promise<Route[]> {
  const routes = await Promise.all(
    subscriptions.map(async ({ app, events, commands }) => {
      if (commands.length > 0) {
        await createQueue(sqs, app, 'commands')
      }

      if (events.length === 0) {
        return []
      }

      const queueUrl = await createQueue(sqs, app, 'events')

      return [{ queueUrl, patterns: events }]
    }),
  )

  return routes.flat()
}

/** The queues whose app subscribed to this event. */
export function matchingQueues(
  routes: Route[],
  event: { source: string; 'detail-type': string },
): string[] {
  return routes
    .filter(({ patterns }) =>
      patterns.some(
        ({ source, type }) =>
          source === event.source && type === event['detail-type'],
      ),
    )
    .map(({ queueUrl }) => queueUrl)
}

async function createQueue(
  sqs: SQSClient,
  app: AppName,
  kind: QueueKind,
): Promise<string> {
  const { queue, deadLetterQueue } = queueNames('local', app, kind)

  const dlq = await sqs.send(
    new CreateQueueCommand({ QueueName: deadLetterQueue }),
  )
  const { Attributes } = await sqs.send(
    new GetQueueAttributesCommand({
      QueueUrl: dlq.QueueUrl,
      AttributeNames: ['QueueArn'],
    }),
  )
  const { QueueUrl } = await sqs.send(
    new CreateQueueCommand({
      QueueName: queue,
      Attributes: {
        RedrivePolicy: JSON.stringify({
          deadLetterTargetArn: Attributes?.QueueArn,
          maxReceiveCount: MAX_RECEIVE_COUNT,
        }),
      },
    }),
  )

  if (!QueueUrl) {
    throw new Error(`ElasticMQ returned no URL for ${queue}`)
  }

  return QueueUrl
}
