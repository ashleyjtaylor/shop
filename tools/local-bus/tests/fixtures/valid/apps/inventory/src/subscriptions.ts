import { defineSubscriptions } from '@shop/messaging/subscriptions'

export default defineSubscriptions({
  app: 'inventory',
  events: { orders: ['OrderCancelled'] },
  commands: ['ReserveStock'],
})
