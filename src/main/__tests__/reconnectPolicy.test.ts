import { describe, expect, it } from 'vitest'
import { ReconnectPolicy } from '../realtime/reconnectPolicy'

describe('ReconnectPolicy', () => {
  it('applies bounded exponential backoff with injectable jitter', () => {
    const policy = new ReconnectPolicy({ maxAttempts: 4, baseDelayMs: 100, maxDelayMs: 250, jitterRatio: 0, random: () => 0.5 })
    expect([policy.nextDelay(), policy.nextDelay(), policy.nextDelay(), policy.nextDelay(), policy.nextDelay()]).toEqual([100, 200, 250, 250, null])
    expect(policy.getAttempts()).toBe(4)
    policy.reset()
    expect(policy.nextDelay()).toBe(100)
  })
})
