import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  deleteRecordingDirectory,
  recoverInterruptedRecordings,
} from '../audio/recordingRecovery'
import type { RecordingManifest } from '../audio/recordingService'
import type { RecordingIndexEntry } from '../audio/wavWriter'

describe('recording recovery', () => {
  let base: string

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'raven-recording-recovery-'))
  })

  afterEach(() => {
    rmSync(base, { recursive: true, force: true })
  })

  it('repairs incomplete tails and finalizes a crash-interrupted recording', async () => {
    const directory = join(base, 'crashed')
    mkdirSync(directory, { mode: 0o700 })
    const pcm = Buffer.alloc(650, 1)
    writeFileSync(join(directory, 'mic.pcm'), pcm)
    writeFileSync(join(directory, 'system.pcm'), Buffer.alloc(0))
    const entry: RecordingIndexEntry = {
      source: 'mic', sequence: 1, capturedAtMonotonicMs: 1000, offset: 0, bytes: 640,
    }
    writeFileSync(join(directory, 'mic.index.jsonl'), `${JSON.stringify(entry)}\n{"partial":`)
    writeFileSync(join(directory, 'system.index.jsonl'), '')
    const manifest = manifestFixture('crashed')
    writeFileSync(join(directory, 'manifest.json'), JSON.stringify(manifest))

    const report = await recoverInterruptedRecordings(base, () => 5000)
    expect(report.errors).toEqual([])
    expect(report.recovered).toHaveLength(1)
    expect(statSync(join(directory, 'mic.pcm')).size).toBe(640)
    expect(statSync(join(directory, 'mix.wav')).size).toBeGreaterThan(44)
    const recovered = JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8')) as RecordingManifest
    expect(recovered).toMatchObject({ state: 'recovered', finalizedAt: 5000 })
  })

  it('deletes only an exact child meeting directory', () => {
    mkdirSync(join(base, 'meeting-1'))
    expect(deleteRecordingDirectory(base, '../meeting-1')).toBe(false)
    expect(deleteRecordingDirectory(base, 'meeting-1')).toBe(true)
    expect(deleteRecordingDirectory(base, 'meeting-1')).toBe(false)
  })
})

function manifestFixture(meetingId: string): RecordingManifest {
  const track = (source: 'mic' | 'system') => ({
    rawFile: `${source}.pcm`,
    indexFile: `${source}.index.jsonl`,
    wavFile: `${source}.wav`,
    frames: 0,
    rawBytes: 0,
    firstCapturedAtMonotonicMs: null,
    lastCapturedAtMonotonicMs: null,
    firstSequence: null,
    lastSequence: null,
  })
  return {
    version: 2,
    meetingId,
    state: 'recording',
    format: 'pcm_s16le',
    sampleRate: 16000,
    channels: 1,
    startedAt: 1,
    finalizedAt: null,
    stopReason: null,
    timelineStartMonotonicMs: null,
    timelineEndMonotonicMs: null,
    mixFile: 'mix.wav',
    tracks: { mic: track('mic'), system: track('system') },
    assets: [],
  }
}
