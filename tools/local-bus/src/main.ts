import { join } from 'node:path'
import { SQSClient } from '@aws-sdk/client-sqs'
import { loadSubscriptions } from './load-subscriptions.ts'
import { createQueues } from './queues.ts'
import { createBus } from './server.ts'

const PORT = 4010
const ELASTICMQ_URL = 'http://127.0.0.1:9324'

const root = join(import.meta.dirname, '../../..')
// ElasticMQ accepts any credentials, but the SDK won't send a request without them.
const sqs = new SQSClient({
  endpoint: ELASTICMQ_URL,
  region: 'eu-west-1',
  credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
})

const subscriptions = await loadSubscriptions(root)
const routes = await createQueues(sqs, subscriptions).catch((error) => {
  throw new Error(
    `Can't create queues in ElasticMQ at ${ELASTICMQ_URL}. Start it with: docker compose up --detach --wait`,
    { cause: error },
  )
})

const server = createBus({ sqs, routes })

server.listen(PORT, '127.0.0.1', () => {
  const apps = subscriptions.map(({ app }) => app).join(', ')

  console.log(`local-bus is on http://127.0.0.1:${PORT}`)
  console.log(`Apps with subscriptions: ${apps || 'none yet'}`)
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close()
    server.closeAllConnections()
    sqs.destroy()
  })
}
