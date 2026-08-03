import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { RecordingRoute, type RecordingManifest } from '../audio/recordingRoute'
import type { AudioFrame } from '../audio/types'

function frame(source: 'mic' | 'system', sequence: number, value: number): AudioFrame {
  const data = Buffer.alloc(640)
  for (let offset = 0; offset < data.byteLength; offset += 2) data.writeInt16LE(value, offset)
  return {
    source,
    sequence,
    capturedAtMonotonicMs: sequence * 20,
    format: 'pcm_s16le',
    sampleRate: 16000,
    channels: 1,
    data,
  }
}

describe('RecordingRoute', () => {
  let directory: string

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'raven-recording-route-'))
  })

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true })
  })

  it('creates no audio artifact before explicit recording consent', () => {
    const route = new RecordingRoute({ baseDirectory: () => directory })
    route.handleFrame(frame('mic', 1, 1000))
    expect(readdirSync(directory)).toEqual([])
    expect(route.getActiveDirectory()).toBeNull()
  })

  it('writes separate progressive source tracks and a finalized manifest', async () => {
    const route = new RecordingRoute({
      baseDirectory: () => directory,
      now: () => 5000,
      manifestEveryFrames: 1,
    })
    await route.start({ meetingId: 'meeting-1', startedAt: 1000 })
    route.handleFrame(frame('mic', 1, 1000))
    route.handleFrame(frame('system', 2, 2000))
    await route.stop('USER_DISABLED')

    const session = join(directory, 'meeting-1')
    expect(statSync(join(session, 'mic.pcm')).size).toBe(640)
    expect(statSync(join(session, 'system.pcm')).size).toBe(640)
    expect(statSync(join(session, 'mic.index.jsonl')).size).toBeGreaterThan(0)
    expect(statSync(join(session, 'system.index.jsonl')).size).toBeGreaterThan(0)
    expect(statSync(join(session, 'mic.wav')).size).toBe(44 + 1280)
    expect(statSync(join(session, 'system.wav')).size).toBe(44 + 1280)
    expect(statSync(join(session, 'mix.wav')).size).toBe(44 + 1280)
    const manifest = JSON.parse(readFileSync(join(session, 'manifest.json'), 'utf8')) as RecordingManifest
    expect(manifest).toMatchObject({
      state: 'finalized',
      stopReason: 'USER_DISABLED',
      finalizedAt: 5000,
      timelineStartMonotonicMs: 20,
      timelineEndMonotonicMs: 60,
      tracks: {
        mic: { frames: 1, rawBytes: 640, firstSequence: 1, lastSequence: 1 },
        system: { frames: 1, rawBytes: 640, firstSequence: 2, lastSequence: 2 },
      },
    })
    expect(manifest.assets.map((asset) => asset.track)).toEqual(['mic', 'system', 'mix'])
    expect(manifest.assets.every((asset) => asset.sha256.length === 64)).toBe(true)
  })

  it('sanitizes the meeting identifier before using it as a path', async () => {
    const route = new RecordingRoute({ baseDirectory: () => directory })
    await route.start({ meetingId: '../unsafe', startedAt: 1000 })
    expect(route.getActiveDirectory()).toBe(join(directory, '___unsafe'))
    await route.stop('USER_DISABLED')
  })

  it('marks capture failures as interrupted and stops idempotently', async () => {
    const route = new RecordingRoute({ baseDirectory: () => directory })
    await route.start({ meetingId: 'meeting-2', startedAt: 1000 })
    await route.stop('CAPTURE_DIED')
    await route.stop('CAPTURE_DIED')
    const manifest = JSON.parse(
      readFileSync(join(directory, 'meeting-2', 'manifest.json'), 'utf8'),
    ) as RecordingManifest
    expect(manifest.state).toBe('interrupted')
  })
})
