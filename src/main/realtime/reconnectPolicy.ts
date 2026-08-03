export interface ReconnectPolicyOptions {
  maxAttempts?: number
  baseDelayMs?: number
  maxDelayMs?: number
  jitterRatio?: number
  random?: () => number
}

export class ReconnectPolicy {
  private readonly maxAttempts: number
  private readonly baseDelayMs: number
  private readonly maxDelayMs: number
  private readonly jitterRatio: number
  private readonly random: () => number
  private attempts = 0

  constructor(options: ReconnectPolicyOptions = {}) {
    this.maxAttempts = options.maxAttempts ?? 5
    this.baseDelayMs = options.baseDelayMs ?? 500
    this.maxDelayMs = options.maxDelayMs ?? 8_000
    this.jitterRatio = options.jitterRatio ?? 0.2
    this.random = options.random ?? Math.random
  }

  nextDelay(): number | null {
    if (this.attempts >= this.maxAttempts) return null
    const raw = Math.min(this.maxDelayMs, this.baseDelayMs * (2 ** this.attempts))
    this.attempts++
    const jitter = raw * this.jitterRatio * ((this.random() * 2) - 1)
    return Math.max(0, Math.round(raw + jitter))
  }

  reset(): void { this.attempts = 0 }
  getAttempts(): number { return this.attempts }
  getMaxAttempts(): number { return this.maxAttempts }
}
