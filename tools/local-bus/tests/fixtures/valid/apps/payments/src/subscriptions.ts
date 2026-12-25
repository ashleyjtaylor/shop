import { defineSubscriptions } from '@shop/messaging/subscriptions'

export default defineSubscriptions({
  app: 'payments',
  events: { inventory: ['StockReserved'], orders: ['OrderCancelled'] },
})
