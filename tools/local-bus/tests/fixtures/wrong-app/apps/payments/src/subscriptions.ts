import { defineSubscriptions } from '@shop/messaging/subscriptions'

export default defineSubscriptions({
  app: 'orders',
  events: { inventory: ['StockReserved'] },
})
