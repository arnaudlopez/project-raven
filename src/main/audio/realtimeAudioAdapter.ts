import type { AudioFrame } from './types'

const INPUT_RATE = 16000
const OUTPUT_RATE = 24000

export interface RealtimeAudioAdapterOptions {
  reorderWindowMs?: number
  outputChunkMs?: number
  maxBufferedMs?: number
}

export interface RealtimeAudioAdapterStats {
  inputFrames: number
  outputChunks: number
  lateFrames: number
  droppedFrames: number
}

interface MixedSample {
  sum: number
  sources: number
}

export function resamplePcm16Mono16To24(input: Buffer): Buffer {
  if (input.byteLength % 2 !== 0) throw new Error('PCM16 buffer must contain whole samples')
  const inputSamples = input.byteLength / 2
  if (inputSamples === 0) return Buffer.alloc(0)

  const outputSamples = Math.round(inputSamples * OUTPUT_RATE / INPUT_RATE)
  const output = Buffer.allocUnsafe(outputSamples * 2)

  for (let outputIndex = 0; outputIndex < outputSamples; outputIndex++) {
    const sourcePosition = outputIndex * INPUT_RATE / OUTPUT_RATE
    const leftIndex = Math.floor(sourcePosition)
    const rightIndex = Math.min(leftIndex + 1, inputSamples - 1)
    const fraction = sourcePosition - leftIndex
    const left = input.readInt16LE(leftIndex * 2)
    const right = input.readInt16LE(rightIndex * 2)
    const interpolated = Math.round(left + (right - left) * fraction)
    output.writeInt16LE(Math.max(-32768, Math.min(32767, interpolated)), outputIndex * 2)
  }

  return output
}

/**
 * Builds a bounded chronological mono timeline from the two Raven source
 * streams, then emits deterministic 24 kHz PCM chunks for Realtime.
 *
 * Timestamps are converted to absolute 16 kHz sample positions. A short
 * reorder window absorbs main-process scheduling jitter; samples arriving
 * after their timeline region was emitted are rejected instead of being
 * silently appended out of order.
 */
export class RealtimeAudioAdapter {
  private readonly reorderWindowMs: number
  private readonly outputChunkSamples: number
  private readonly maxBufferedSamples: number
  private readonly pending = new Map<number, MixedSample>()
  private nextOutputSample: number | null = null
  private latestStartSample: number | null = null
  private maxWrittenSampleExclusive: number | null = null
  private hasEmitted = false
  private stats: RealtimeAudioAdapterStats = {
    inputFrames: 0,
    outputChunks: 0,
    lateFrames: 0,
    droppedFrames: 0,
  }

  constructor(options: RealtimeAudioAdapterOptions = {}) {
    const outputChunkMs = options.outputChunkMs ?? 20
    this.reorderWindowMs = options.reorderWindowMs ?? 80
    this.outputChunkSamples = Math.round(INPUT_RATE * outputChunkMs / 1000)
    this.maxBufferedSamples = Math.round(INPUT_RATE * (options.maxBufferedMs ?? 500) / 1000)
    if (this.outputChunkSamples <= 0) throw new Error('outputChunkMs must be positive')
  }

  push(frame: AudioFrame): Buffer[] {
    this.validateFrame(frame)
    this.stats.inputFrames++

    const startSample = Math.round(frame.capturedAtMonotonicMs * INPUT_RATE / 1000)
    const frameSamples = frame.data.byteLength / 2
    const endSample = startSample + frameSamples

    if (this.hasEmitted && this.nextOutputSample !== null && endSample <= this.nextOutputSample) {
      this.stats.lateFrames++
      this.stats.droppedFrames++
      return []
    }

    if (this.nextOutputSample === null || (!this.hasEmitted && startSample < this.nextOutputSample)) {
      this.nextOutputSample = startSample
    }
    this.latestStartSample = this.latestStartSample === null
      ? startSample
      : Math.max(this.latestStartSample, startSample)
    this.maxWrittenSampleExclusive = this.maxWrittenSampleExclusive === null
      ? endSample
      : Math.max(this.maxWrittenSampleExclusive, endSample)

    const firstUsableSample = Math.max(startSample, this.nextOutputSample)
    if (firstUsableSample > startSample) this.stats.lateFrames++

    for (let index = firstUsableSample; index < endSample; index++) {
      const inputIndex = index - startSample
      const value = frame.data.readInt16LE(inputIndex * 2)
      const previous = this.pending.get(index)
      if (previous) {
        previous.sum += value
        previous.sources++
      } else {
        this.pending.set(index, { sum: value, sources: 1 })
      }
    }

    return this.drain(false)
  }

  finish(): Buffer[] {
    return this.drain(true)
  }

  reset(): void {
    this.pending.clear()
    this.nextOutputSample = null
    this.latestStartSample = null
    this.maxWrittenSampleExclusive = null
    this.hasEmitted = false
    this.stats = { inputFrames: 0, outputChunks: 0, lateFrames: 0, droppedFrames: 0 }
  }

  getStats(): RealtimeAudioAdapterStats {
    return { ...this.stats }
  }

  private drain(force: boolean): Buffer[] {
    if (this.nextOutputSample === null || this.maxWrittenSampleExclusive === null) return []

    const reorderSamples = Math.round(INPUT_RATE * this.reorderWindowMs / 1000)
    const normalBoundary = (this.latestStartSample ?? this.nextOutputSample) - reorderSamples
    const forcedByBound = (this.latestStartSample ?? this.nextOutputSample) - this.maxBufferedSamples
    const flushBoundary = force
      ? this.maxWrittenSampleExclusive
      : Math.max(normalBoundary, forcedByBound)
    const chunks: Buffer[] = []

    while (this.nextOutputSample < this.maxWrittenSampleExclusive) {
      const remaining = this.maxWrittenSampleExclusive - this.nextOutputSample
      const inputCount = force
        ? Math.min(this.outputChunkSamples, remaining)
        : this.outputChunkSamples
      if (!force && this.nextOutputSample + inputCount > flushBoundary) break

      const mixed = Buffer.alloc(inputCount * 2)
      for (let offset = 0; offset < inputCount; offset++) {
        const timelineIndex = this.nextOutputSample + offset
        const sample = this.pending.get(timelineIndex)
        // Sum the distinct source streams so a silent source never halves the
        // active one. Saturation is explicit and deterministic on overlap.
        const value = sample ? Math.max(-32768, Math.min(32767, sample.sum)) : 0
        mixed.writeInt16LE(value, offset * 2)
        this.pending.delete(timelineIndex)
      }

      this.nextOutputSample += inputCount
      this.hasEmitted = true
      const resampled = resamplePcm16Mono16To24(mixed)
      if (resampled.byteLength > 0) {
        chunks.push(resampled)
        this.stats.outputChunks++
      }
    }

    return chunks
  }

  private validateFrame(frame: AudioFrame): void {
    if (frame.format !== 'pcm_s16le' || frame.sampleRate !== INPUT_RATE || frame.channels !== 1) {
      throw new Error('Realtime route requires mono pcm_s16le at 16000 Hz')
    }
    if (!Number.isFinite(frame.capturedAtMonotonicMs) || frame.capturedAtMonotonicMs < 0) {
      throw new Error('AudioFrame requires a non-negative monotonic timestamp')
    }
    if (!Number.isSafeInteger(frame.sequence) || frame.sequence < 0) {
      throw new Error('AudioFrame requires a non-negative integer sequence')
    }
    if (frame.data.byteLength % 2 !== 0) {
      throw new Error('AudioFrame PCM payload must contain whole int16 samples')
    }
  }
}
