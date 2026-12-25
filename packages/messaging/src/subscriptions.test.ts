import { describe, expect, it } from 'vitest'
import { defineSubscriptions } from './subscriptions.ts'

describe('defineSubscriptions', () => {
  it('should turn events into source and type pairs', () => {
    const subscriptions = defineSubscriptions({
      app: 'payments',
      events: {
        inventory: ['StockReserved'],
        orders: ['OrderConfirmed', 'OrderCancelled'],
      },
    })

    expect(subscriptions.events).toEqual([
      { source: 'shop.inventory', type: 'StockReserved' },
      { source: 'shop.orders', type: 'OrderConfirmed' },
      { source: 'shop.orders', type: 'OrderCancelled' },
    ])
  })

  it('should keep the app name and its commands', () => {
    expect(
      defineSubscriptions({ app: 'inventory', commands: ['ReserveStock'] }),
    ).toEqual({ app: 'inventory', events: [], commands: ['ReserveStock'] })
  })

  it('should allow an app that subscribes to nothing', () => {
    expect(defineSubscriptions({ app: 'api' })).toEqual({
      app: 'api',
      events: [],
      commands: [],
    })
  })

  it('should allow two apps to publish events with the same name', () => {
    const { events } = defineSubscriptions({
      app: 'notifications',
      events: { orders: ['Updated'], catalog: ['Updated'] },
    })

    expect(events).toHaveLength(2)
  })

  it.each(['orderPlaced', 'order.placed', 'Order Placed', ''])(
    'should reject the event name "%s"',
    (name) => {
      expect(() =>
        defineSubscriptions({ app: 'inventory', events: { orders: [name] } }),
      ).toThrow(
        `inventory events from orders: '${name}' must look like 'OrderPlaced'`,
      )
    },
  )

  it('should reject a badly named command', () => {
    expect(() =>
      defineSubscriptions({ app: 'inventory', commands: ['reserve-stock'] }),
    ).toThrow("inventory commands: 'reserve-stock' must look like")
  })

  it('should reject an event or command listed twice', () => {
    expect(() =>
      defineSubscriptions({
        app: 'inventory',
        events: { orders: ['OrderPlaced', 'OrderPlaced'] },
      }),
    ).toThrow("'OrderPlaced' is listed twice")

    expect(() =>
      defineSubscriptions({
        app: 'inventory',
        commands: ['ReserveStock', 'ReserveStock'],
      }),
    ).toThrow("'ReserveStock' is listed twice")
  })
})
