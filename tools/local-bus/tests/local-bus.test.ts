import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import {
  EventBridgeClient,
  ListRulesCommand,
  PutEventsCommand,
  type PutEventsRequestEntry,
} from '@aws-sdk/client-eventbridge'
import {
  GetQueueAttributesCommand,
  GetQueueUrlCommand,
  ListQueuesCommand,
  ReceiveMessageCommand,
  SQSClient,
} from '@aws-sdk/client-sqs'
import {
  GenericContainer,
  type StartedTestContainer,
  Wait,
} from 'testcontainers'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadSubscriptions } from '../src/load-subscriptions.ts'
import { createQueues } from '../src/queues.ts'
import { createBus } from '../src/server.ts'

// Keep this the same as in compose.yaml.
const ELASTICMQ_IMAGE = 'softwaremill/elasticmq-native:1.7.1'

const aws = {
  region: 'eu-west-1',
  credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
}

let elasticmq: StartedTestContainer
let server: Server
let sqs: SQSClient
let eventBridge: EventBridgeClient

beforeAll(async () => {
  elasticmq = await new GenericContainer(ELASTICMQ_IMAGE)
    .withExposedPorts(9324)
    .withWaitStrategy(Wait.forHttp('/?Action=ListQueues', 9324))
    .start()

  sqs = new SQSClient({
    ...aws,
    endpoint: `http://${elasticmq.getHost()}:${elasticmq.getMappedPort(9324)}`,
  })

  const root = join(import.meta.dirname, 'fixtures/valid')
  const routes = await createQueues(sqs, await loadSubscriptions(root))

  server = createBus({ sqs, routes, log: () => {} })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })

  const { port } = server.address() as AddressInfo

  eventBridge = new EventBridgeClient({
    ...aws,
    endpoint: `http://127.0.0.1:${port}`,
  })
})

afterAll(async () => {
  eventBridge?.destroy()
  sqs?.destroy()
  server?.close()
  await elasticmq?.stop()
})

describe('queues', () => {
  it('creates only the queues the apps need, each with a DLQ', async () => {
    const { QueueUrls = [] } = await sqs.send(new ListQueuesCommand())

    expect(QueueUrls.map((url) => url.split('/').at(-1)).sort()).toEqual([
      'shop-local-inventory-commands',
      'shop-local-inventory-commands-dlq',
      'shop-local-inventory-events',
      'shop-local-inventory-events-dlq',
      'shop-local-payments-events',
      'shop-local-payments-events-dlq',
    ])
  })

  it('moves messages to the DLQ after 5 receives', async () => {
    const { Attributes } = await sqs.send(
      new GetQueueAttributesCommand({
        QueueUrl: await urlOf('payments-events'),
        AttributeNames: ['RedrivePolicy'],
      }),
    )

    expect(JSON.parse(Attributes?.RedrivePolicy ?? '')).toEqual({
      deadLetterTargetArn: expect.stringMatching(
        /:shop-local-payments-events-dlq$/,
      ),
      maxReceiveCount: 5,
    })
  })
})

describe('PutEvents', () => {
  it('delivers an event to every subscribed queue', async () => {
    const { FailedEntryCount, Entries } = await publish({
      Source: 'shop.orders',
      DetailType: 'OrderCancelled',
      Detail: '{"orderId":"o-1"}',
      Time: new Date('2026-12-25T10:00:00.123Z'),
    })
    const event = {
      version: '0',
      id: Entries?.[0]?.EventId,
      'detail-type': 'OrderCancelled',
      source: 'shop.orders',
      account: '000000000000',
      time: '2026-12-25T10:00:00Z',
      region: 'eu-west-1',
      resources: [],
      detail: { orderId: 'o-1' },
    }

    expect(FailedEntryCount).toBe(0)
    expect(await receive('payments-events')).toEqual([event])
    expect(await receive('inventory-events')).toEqual([event])
  })

  it('skips queues that are not subscribed', async () => {
    await publish({ Source: 'shop.inventory', DetailType: 'StockReserved' })

    expect(await receive('payments-events')).toHaveLength(1)
    expect(await receive('inventory-events')).toEqual([])
    expect(await receive('inventory-commands')).toEqual([])
  })

  it('accepts an event that nobody subscribed to', async () => {
    const result = await publish({
      Source: 'shop.orders',
      DetailType: 'OrderPlaced',
    })

    expect(result.FailedEntryCount).toBe(0)
  })

  it('reports a bad entry and still delivers the others', async () => {
    const { FailedEntryCount, Entries } = await publish(
      { Source: 'shop.inventory', DetailType: 'StockReserved', Detail: '[]' },
      { Source: 'shop.inventory', DetailType: 'StockReserved' },
    )

    expect(FailedEntryCount).toBe(1)
    expect(Entries?.[0]?.ErrorCode).toBe('MalformedDetail')
    expect(Entries?.[1]?.EventId).toBeDefined()
    expect(await receive('payments-events')).toHaveLength(1)
  })

  it('rejects more than 10 events', async () => {
    const entries = Array.from({ length: 11 }, () => ({
      Source: 'shop.inventory',
      DetailType: 'StockReserved',
    }))

    await expect(publish(...entries)).rejects.toThrow('1 to 10 events')
  })
})

it('rejects every other EventBridge operation', async () => {
  await expect(eventBridge.send(new ListRulesCommand())).rejects.toThrow(
    'only supports PutEvents',
  )
})

function publish(...entries: PutEventsRequestEntry[]) {
  return eventBridge.send(
    new PutEventsCommand({
      Entries: entries.map((entry) => ({
        EventBusName: 'shop-local',
        Detail: '{}',
        ...entry,
      })),
    }),
  )
}

// The bus answers after it has delivered, so there is nothing to wait for.
async function receive(name: string): Promise<unknown[]> {
  const { Messages = [] } = await sqs.send(
    new ReceiveMessageCommand({
      QueueUrl: await urlOf(name),
      MaxNumberOfMessages: 10,
    }),
  )

  return Messages.map(({ Body = '' }) => JSON.parse(Body))
}

async function urlOf(name: string): Promise<string | undefined> {
  const { QueueUrl } = await sqs.send(
    new GetQueueUrlCommand({ QueueName: `shop-local-${name}` }),
  )

  return QueueUrl
}
