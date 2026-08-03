import { describe, expect, it, vi } from 'vitest'
import { SessionRotation } from '../realtime/sessionRotation'

describe('SessionRotation', () => {
  it('fires once before the configured session limit and can be cancelled', () => {
    vi.useFakeTimers()
    const callback = vi.fn()
    const rotation = new SessionRotation({ maxSessionAgeMs: 54 * 60 * 1000 })
    rotation.arm(callback)
    vi.advanceTimersByTime(53 * 60 * 1000)
    expect(callback).not.toHaveBeenCalled()
    vi.advanceTimersByTime(60 * 1000)
    expect(callback).toHaveBeenCalledOnce()
    expect(rotation.isArmed()).toBe(false)
    rotation.arm(callback)
    rotation.cancel()
    vi.runAllTimers()
    expect(callback).toHaveBeenCalledOnce()
    vi.useRealTimers()
  })
})
