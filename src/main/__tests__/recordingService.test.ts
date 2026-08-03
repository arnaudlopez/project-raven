import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RecordingService } from '../audio/recordingService'
import type { AudioFrame } from '../audio/types'
import type { RecordingFinalization } from '../postmeeting/types'

function frame(source: 'mic' | 'system', sequence: number, capturedAt: number, value: number): AudioFrame {
  const data = Buffer.alloc(640)
  for (let offset = 0; offset < data.length; offset += 2) data.writeInt16LE(value, offset)
  return {
    source,
    sequence,
    capturedAtMonotonicMs: capturedAt,
    format: 'pcm_s16le',
    sampleRate: 16000,
    channels: 1,
    data,
  }
}

describe('RecordingService', () => {
  let directory: string

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'raven-recording-service-'))
  })

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true })
  })

  it('renders aligned source tracks and clips overlapping samples in the mix', async () => {
    let finalization: RecordingFinalization | null = null
    const service = new RecordingService({
      baseDirectory: () => directory,
      syncEveryFrames: 1,
      onFinalized: (result) => { finalization = result },
    })
    await service.start({ meetingId: 'overlap', startedAt: 1 })
    service.handleFrame(frame('mic', 1, 1000, 20_000))
    service.handleFrame(frame('system', 2, 1000, 20_000))
    service.handleFrame(frame('mic', 3, 1040, 1_000))
    await service.stop('USER_DISABLED')

    expect(finalization).not.toBeNull()
    const mix = readFileSync(join(directory, 'overlap', 'mix.wav'))
    expect(mix.readInt16LE(44)).toBe(32767)
    expect(mix.readInt16LE(44 + 40 * 16_000 * 2 / 1000)).toBe(1000)
    expect(finalization?.assets.every((asset) => asset.durationMs === 60)).toBe(true)
  })

  it('does not wait for or call any network dependency while finalizing', async () => {
    const finalized = vi.fn()
    const service = new RecordingService({ baseDirectory: () => directory, onFinalized: finalized })
    await service.start({ meetingId: 'local-only', startedAt: 1 })
    service.handleFrame(frame('mic', 1, 1000, 1000))
    await service.stop('USER_DISABLED')
    expect(finalized).toHaveBeenCalledOnce()
    expect(finalized.mock.calls[0][0]).toMatchObject({ meetingId: 'local-only', recovered: false })
  })
})
