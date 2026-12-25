import { describe, expect, it } from 'vitest'
import { matchingQueues, type Route } from './queues.ts'

const routes: Route[] = [
  {
    queueUrl: 'payments',
    patterns: [
      { source: 'shop.inventory', type: 'StockReserved' },
      { source: 'shop.orders', type: 'OrderCancelled' },
    ],
  },
  {
    queueUrl: 'inventory',
    patterns: [{ source: 'shop.orders', type: 'OrderCancelled' }],
  },
]

describe('matchingQueues', () => {
  it('should return every queue that is subscribed', () => {
    const event = { source: 'shop.orders', 'detail-type': 'OrderCancelled' }

    expect(matchingQueues(routes, event)).toEqual(['payments', 'inventory'])
  })

  it('should leave out queues that are not subscribed', () => {
    const event = { source: 'shop.inventory', 'detail-type': 'StockReserved' }

    expect(matchingQueues(routes, event)).toEqual(['payments'])
  })

  it('should need both the source and the type to match', () => {
    const event = { source: 'shop.orders', 'detail-type': 'StockReserved' }

    expect(matchingQueues(routes, event)).toEqual([])
  })
})
