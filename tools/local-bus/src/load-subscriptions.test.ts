import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadSubscriptions } from './load-subscriptions.ts'

const fixtures = join(import.meta.dirname, '../tests/fixtures')

describe('loadSubscriptions', () => {
  it('should load the subscriptions of every app', async () => {
    const subscriptions = await loadSubscriptions(join(fixtures, 'valid'))

    expect(subscriptions.map(({ app }) => app)).toEqual([
      'inventory',
      'payments',
    ])
  })

  it('should return nothing when there are no apps', async () => {
    expect(await loadSubscriptions(import.meta.dirname)).toEqual([])
  })

  it("should reject a file that names another folder's app", async () => {
    await expect(
      loadSubscriptions(join(fixtures, 'wrong-app')),
    ).rejects.toThrow("says app: 'orders', but it's in apps/payments")
  })
})
