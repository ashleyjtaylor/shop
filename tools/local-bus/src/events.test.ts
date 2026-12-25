import { describe, expect, it } from 'vitest'
import { type PutEventsEntry, toEvent } from './events.ts'

const entry: PutEventsEntry = {
  Source: 'shop.orders',
  DetailType: 'OrderPlaced',
  Detail: '{"orderId":"o-1"}',
  EventBusName: 'shop-local',
}

describe('toEvent', () => {
  it('should wrap an entry the way EventBridge does', () => {
    expect(toEvent({ ...entry, Time: 1798196155.651 })).toEqual({
      version: '0',
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      'detail-type': 'OrderPlaced',
      source: 'shop.orders',
      account: '000000000000',
      time: '2026-12-25T10:55:55Z',
      region: 'eu-west-1',
      resources: [],
      detail: { orderId: 'o-1' },
    })
  })

  it('should use the current time when the entry has none', () => {
    const time = Date.parse(toEvent(entry).time)

    expect(Math.abs(Date.now() - time)).toBeLessThan(5_000)
  })

  it('should keep the resources', () => {
    expect(toEvent({ ...entry, Resources: ['a'] }).resources).toEqual(['a'])
  })

  it('should accept the ARN of the bus', () => {
    const EventBusName =
      'arn:aws:events:eu-west-1:000000000000:event-bus/shop-local'

    expect(() => toEvent({ ...entry, EventBusName })).not.toThrow()
  })

  it.each(['Source', 'DetailType', 'Detail'])(
    'should reject an entry without %s',
    (field) => {
      expect(() => toEvent({ ...entry, [field]: undefined })).toThrow(
        `${field} is required`,
      )
    },
  )

  it.each(['not json', '[]', 'null', '"text"'])(
    'should reject %s as the detail',
    (Detail) => {
      expect(() => toEvent({ ...entry, Detail })).toThrow(
        expect.objectContaining({ code: 'MalformedDetail' }),
      )
    },
  )

  it.each([undefined, 'default', 'shop-dev'])(
    'should reject %s as the bus name',
    (EventBusName) => {
      expect(() => toEvent({ ...entry, EventBusName })).toThrow(
        "EventBusName must be 'shop-local'",
      )
    },
  )

  it('should reject an invalid time', () => {
    expect(() => toEvent({ ...entry, Time: Number.NaN })).toThrow(
      'Time is not a valid timestamp',
    )
  })
})
