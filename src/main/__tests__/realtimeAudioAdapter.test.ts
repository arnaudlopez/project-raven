import { describe, expect, it } from 'vitest'
import { RealtimeAudioAdapter, resamplePcm16Mono16To24 } from '../audio/realtimeAudioAdapter'
import type { AudioFrame, AudioSource } from '../audio/types'

function pcm(value: number, samples: number): Buffer {
  const buffer = Buffer.alloc(samples * 2)
  for (let index = 0; index < samples; index++) buffer.writeInt16LE(value, index * 2)
  return buffer
}

function frame(
  source: AudioSource,
  capturedAtMonotonicMs: number,
  sequence: number,
  value: number,
  samples = 320,
): AudioFrame {
  return {
    source,
    capturedAtMonotonicMs,
    sequence,
    format: 'pcm_s16le',
    sampleRate: 16000,
    channels: 1,
    data: pcm(value, samples),
  }
}

describe('resamplePcm16Mono16To24', () => {
  it('preserves exact duration for one second of PCM', () => {
    const result = resamplePcm16Mono16To24(pcm(1000, 16000))
    expect(result.byteLength / 2).toBe(24000)
  })

  it('preserves exact duration across 20 ms chunks without drift', () => {
    let outputSamples = 0
    for (let chunk = 0; chunk < 3000; chunk++) {
      outputSamples += resamplePcm16Mono16To24(pcm(chunk % 100, 320)).byteLength / 2
    }
    expect(outputSamples).toBe(1_440_000)
  })
})

describe('RealtimeAudioAdapter', () => {
  it('reorders delayed source frames within the jitter window', () => {
    const adapter = new RealtimeAudioAdapter({ reorderWindowMs: 80 })
    expect(adapter.push(frame('system', 1040, 2, 2000))).toEqual([])
    expect(adapter.push(frame('mic', 1000, 1, 1000))).toEqual([])
    const emitted = adapter.push(frame('mic', 1140, 3, 3000))

    expect(emitted.length).toBeGreaterThan(0)
    expect(emitted[0].readInt16LE(0)).toBe(1000)
  })

  it('mixes overlapping mic and system samples on one chronology', () => {
    const adapter = new RealtimeAudioAdapter({ reorderWindowMs: 80 })
    adapter.push(frame('mic', 1000, 1, 1000))
    adapter.push(frame('system', 1000, 2, 2000))
    const emitted = adapter.push(frame('mic', 1120, 3, 0))

    expect(emitted[0].readInt16LE(0)).toBe(3000)
  })

  it('emits 24 kHz chunks and flushes the remaining duration exactly', () => {
    const adapter = new RealtimeAudioAdapter({ reorderWindowMs: 40 })
    const chunks = [
      ...adapter.push(frame('mic', 1000, 1, 1000)),
      ...adapter.push(frame('mic', 1020, 2, 1000)),
      ...adapter.push(frame('mic', 1040, 3, 1000)),
      ...adapter.push(frame('mic', 1060, 4, 1000)),
      ...adapter.finish(),
    ]
    const samples = chunks.reduce((total, chunk) => total + chunk.byteLength / 2, 0)
    expect(samples).toBe(1920)
    expect(chunks.every((chunk) => chunk.byteLength % 2 === 0)).toBe(true)
  })

  it('drops frames that arrive after their timeline was emitted', () => {
    const adapter = new RealtimeAudioAdapter({ reorderWindowMs: 0 })
    adapter.push(frame('mic', 1000, 1, 1000))
    adapter.push(frame('mic', 1040, 2, 1000))
    adapter.push(frame('system', 1000, 3, 2000))
    expect(adapter.getStats().droppedFrames).toBe(1)
  })

  it('rejects a mislabeled 24 kHz input instead of silently changing pitch', () => {
    const adapter = new RealtimeAudioAdapter()
    expect(() => adapter.push({ ...frame('mic', 1000, 1, 1000), sampleRate: 24000 as 16000 }))
      .toThrow('16000 Hz')
  })
})
