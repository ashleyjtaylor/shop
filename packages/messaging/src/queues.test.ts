import { describe, expect, it } from 'vitest'
import { queueNames } from './queues.ts'

describe('queueNames', () => {
  it('should include the environment, app and kind', () => {
    expect(queueNames('dev', 'payments', 'events')).toEqual({
      queue: 'shop-dev-payments-events',
      deadLetterQueue: 'shop-dev-payments-events-dlq',
    })
  })

  it('should give commands their own queue', () => {
    expect(queueNames('dev', 'inventory', 'commands').queue).toBe(
      'shop-dev-inventory-commands',
    )
  })
})
