export interface SessionRotationOptions {
  maxSessionAgeMs?: number
  setTimer?: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void
}

export class SessionRotation {
  readonly maxSessionAgeMs: number
  private readonly setTimer: NonNullable<SessionRotationOptions['setTimer']>
  private readonly clearTimer: NonNullable<SessionRotationOptions['clearTimer']>
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(options: SessionRotationOptions = {}) {
    this.maxSessionAgeMs = options.maxSessionAgeMs ?? 54 * 60 * 1000
    this.setTimer = options.setTimer ?? setTimeout
    this.clearTimer = options.clearTimer ?? clearTimeout
    if (this.maxSessionAgeMs <= 0) throw new Error('Realtime rotation age must be positive')
  }

  arm(callback: () => void): void {
    this.cancel()
    this.timer = this.setTimer(() => {
      this.timer = null
      callback()
    }, this.maxSessionAgeMs)
  }

  cancel(): void {
    if (this.timer) this.clearTimer(this.timer)
    this.timer = null
  }

  isArmed(): boolean { return this.timer !== null }
}
