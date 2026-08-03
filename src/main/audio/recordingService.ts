import { app } from 'electron'
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  renameSync,
  writeFileSync,
  writeSync,
} from 'fs'
import { join } from 'path'
import type { AudioAsset, RecordingFinalization } from '../postmeeting/types'
import type { AudioFrame, AudioRouteConsumer, AudioRouteContext, AudioSource } from './types'
import {
  calculateTimelineEnd,
  renderTimelineWav,
  sha256File,
  wavFileBytes,
  type RecordingIndexEntry,
} from './wavWriter'

export interface RecordingTrackManifest {
  rawFile: string
  indexFile: string
  wavFile: string
  frames: number
  rawBytes: number
  firstCapturedAtMonotonicMs: number | null
  lastCapturedAtMonotonicMs: number | null
  firstSequence: number | null
  lastSequence: number | null
}

export interface RecordingManifest {
  version: 2
  meetingId: string
  state: 'recording' | 'finalized' | 'interrupted' | 'recovered'
  format: 'pcm_s16le'
  sampleRate: 16000
  channels: 1
  startedAt: number
  finalizedAt: number | null
  stopReason: string | null
  timelineStartMonotonicMs: number | null
  timelineEndMonotonicMs: number | null
  mixFile: string
  tracks: Record<AudioSource, RecordingTrackManifest>
  assets: AudioAsset[]
}

interface TrackRuntime {
  rawDescriptor: number
  indexDescriptor: number
  nextOffset: number
}

export interface RecordingServiceOptions {
  baseDirectory?: () => string
  now?: () => number
  manifestEveryFrames?: number
  syncEveryFrames?: number
  onError?: (error: Error) => void
  onFinalized?: (finalization: RecordingFinalization) => void
}

/**
 * Network-free, progressively durable recording consumer.
 *
 * Source PCM and a JSONL timeline index are appended together. Bounded fsync
 * checkpoints make the files recoverable after a crash. Final WAV assets and
 * the chronological mix are rendered only after descriptors are safely closed.
 */
export class RecordingService implements AudioRouteConsumer {
  private readonly baseDirectory: () => string
  private readonly now: () => number
  private readonly manifestEveryFrames: number
  private readonly syncEveryFrames: number
  private readonly onError?: (error: Error) => void
  private readonly onFinalized?: (finalization: RecordingFinalization) => void
  private sessionDirectory: string | null = null
  private manifest: RecordingManifest | null = null
  private tracks: Partial<Record<AudioSource, TrackRuntime>> = {}
  private entries: RecordingIndexEntry[] = []
  private framesSinceManifest = 0
  private framesSinceSync = 0
  private faulted = false

  constructor(options: RecordingServiceOptions = {}) {
    this.baseDirectory = options.baseDirectory
      ?? (() => join(app.getPath('userData'), 'recordings'))
    this.now = options.now ?? Date.now
    this.manifestEveryFrames = options.manifestEveryFrames ?? 50
    this.syncEveryFrames = options.syncEveryFrames ?? 100
    this.onError = options.onError
    this.onFinalized = options.onFinalized
  }

  async start(context: AudioRouteContext): Promise<void> {
    if (this.manifest) throw new Error('Recording service is already active')
    const safeMeetingId = context.meetingId.replace(/[^a-zA-Z0-9_-]/g, '_')
    const directory = join(this.baseDirectory(), safeMeetingId)
    mkdirSync(directory, { recursive: true, mode: 0o700 })

    const tracks: Partial<Record<AudioSource, TrackRuntime>> = {}
    try {
      for (const source of ['mic', 'system'] as const) {
        tracks[source] = {
          rawDescriptor: openSync(join(directory, `${source}.pcm`), 'wx', 0o600),
          indexDescriptor: openSync(join(directory, `${source}.index.jsonl`), 'wx', 0o600),
          nextOffset: 0,
        }
      }
    } catch (error) {
      this.closeTracks(tracks)
      throw error
    }

    this.sessionDirectory = directory
    this.tracks = tracks
    this.entries = []
    this.framesSinceManifest = 0
    this.framesSinceSync = 0
    this.faulted = false
    this.manifest = {
      version: 2,
      meetingId: context.meetingId,
      state: 'recording',
      format: 'pcm_s16le',
      sampleRate: 16000,
      channels: 1,
      startedAt: context.startedAt,
      finalizedAt: null,
      stopReason: null,
      timelineStartMonotonicMs: null,
      timelineEndMonotonicMs: null,
      mixFile: 'mix.wav',
      tracks: {
        mic: this.emptyTrack('mic'),
        system: this.emptyTrack('system'),
      },
      assets: [],
    }
    writeManifestAtomic(directory, this.manifest)
  }

  handleFrame(frame: AudioFrame): void {
    if (!this.manifest || this.faulted) return
    const runtime = this.tracks[frame.source]
    if (!runtime) return

    try {
      writeSync(runtime.rawDescriptor, frame.data)
      const entry: RecordingIndexEntry = {
        source: frame.source,
        sequence: frame.sequence,
        capturedAtMonotonicMs: frame.capturedAtMonotonicMs,
        offset: runtime.nextOffset,
        bytes: frame.data.byteLength,
      }
      writeSync(runtime.indexDescriptor, `${JSON.stringify(entry)}\n`)
      runtime.nextOffset += frame.data.byteLength
      this.entries.push(entry)
      this.updateTrack(frame)
      this.framesSinceManifest++
      this.framesSinceSync++
      if (this.framesSinceSync >= this.syncEveryFrames) this.flushDurably()
      else if (this.framesSinceManifest >= this.manifestEveryFrames) this.writeManifest()
    } catch (error) {
      this.faulted = true
      this.onError?.(asError(error))
    }
  }

  async stop(reason: string): Promise<void> {
    if (!this.manifest || !this.sessionDirectory) return
    const manifest = this.manifest
    const directory = this.sessionDirectory
    const entries = [...this.entries]
    let interrupted = this.faulted || reason === 'CAPTURE_DIED'

    try {
      this.flushDurably()
    } catch (error) {
      interrupted = true
      this.onError?.(asError(error))
    } finally {
      this.closeTracks(this.tracks)
      this.tracks = {}
    }

    try {
      manifest.state = interrupted ? 'interrupted' : 'finalized'
      manifest.finalizedAt = this.now()
      manifest.stopReason = reason
      const finalization = await finalizeRecordingDirectory({
        directory,
        manifest,
        entries,
        recovered: false,
      })
      this.onFinalized?.(finalization)
    } catch (error) {
      manifest.state = 'interrupted'
      manifest.finalizedAt = this.now()
      manifest.stopReason = `${reason}:FINALIZE_FAILED`
      writeManifestAtomic(directory, manifest)
      this.onError?.(asError(error))
      throw error
    } finally {
      this.resetRuntime()
    }
  }

  getActiveDirectory(): string | null {
    return this.sessionDirectory
  }

  private emptyTrack(source: AudioSource): RecordingTrackManifest {
    return {
      rawFile: `${source}.pcm`,
      indexFile: `${source}.index.jsonl`,
      wavFile: `${source}.wav`,
      frames: 0,
      rawBytes: 0,
      firstCapturedAtMonotonicMs: null,
      lastCapturedAtMonotonicMs: null,
      firstSequence: null,
      lastSequence: null,
    }
  }

  private updateTrack(frame: AudioFrame): void {
    if (!this.manifest) return
    const track = this.manifest.tracks[frame.source]
    track.frames++
    track.rawBytes += frame.data.byteLength
    track.firstCapturedAtMonotonicMs ??= frame.capturedAtMonotonicMs
    track.lastCapturedAtMonotonicMs = frame.capturedAtMonotonicMs
    track.firstSequence ??= frame.sequence
    track.lastSequence = frame.sequence
    this.manifest.timelineStartMonotonicMs = this.manifest.timelineStartMonotonicMs === null
      ? frame.capturedAtMonotonicMs
      : Math.min(this.manifest.timelineStartMonotonicMs, frame.capturedAtMonotonicMs)
  }

  private flushDurably(): void {
    for (const runtime of Object.values(this.tracks)) {
      if (!runtime) continue
      fsyncSync(runtime.rawDescriptor)
      fsyncSync(runtime.indexDescriptor)
    }
    this.writeManifest()
    this.framesSinceSync = 0
  }

  private writeManifest(): void {
    if (!this.sessionDirectory || !this.manifest) return
    writeManifestAtomic(this.sessionDirectory, this.manifest)
    this.framesSinceManifest = 0
  }

  private closeTracks(tracks: Partial<Record<AudioSource, TrackRuntime>>): void {
    for (const runtime of Object.values(tracks)) {
      if (!runtime) continue
      try { closeSync(runtime.rawDescriptor) } catch { /* best effort */ }
      try { closeSync(runtime.indexDescriptor) } catch { /* best effort */ }
    }
  }

  private resetRuntime(): void {
    this.manifest = null
    this.sessionDirectory = null
    this.tracks = {}
    this.entries = []
    this.framesSinceManifest = 0
    this.framesSinceSync = 0
    this.faulted = false
  }
}

export async function finalizeRecordingDirectory(args: {
  directory: string
  manifest: RecordingManifest
  entries: RecordingIndexEntry[]
  recovered: boolean
}): Promise<RecordingFinalization> {
  const { directory, manifest, entries, recovered } = args
  const timelineStart = entries.reduce<number | null>((minimum, entry) => (
    minimum === null ? entry.capturedAtMonotonicMs : Math.min(minimum, entry.capturedAtMonotonicMs)
  ), null)
  const timelineEnd = calculateTimelineEnd(entries, timelineStart)
  const rawFiles = {
    mic: join(directory, manifest.tracks.mic.rawFile),
    system: join(directory, manifest.tracks.system.rawFile),
  }
  const assetInputs = [
    { track: 'mic' as const, entries: entries.filter((entry) => entry.source === 'mic') },
    { track: 'system' as const, entries: entries.filter((entry) => entry.source === 'system') },
    { track: 'mix' as const, entries },
  ]
  const assets: AudioAsset[] = []

  for (const input of assetInputs) {
    const targetPath = join(
      directory,
      input.track === 'mix' ? manifest.mixFile : manifest.tracks[input.track].wavFile,
    )
    const rendered = renderTimelineWav({
      targetPath,
      rawFiles,
      entries: input.entries,
      timelineStartMonotonicMs: timelineStart,
      timelineEndMonotonicMs: timelineEnd,
      mix: input.track === 'mix',
    })
    assets.push({
      track: input.track,
      path: targetPath,
      codec: 'wav_pcm_s16le',
      sampleRate: 16000,
      channels: 1,
      durationMs: rendered.durationMs,
      bytes: wavFileBytes(targetPath),
      sha256: await sha256File(targetPath),
      timelineStartMonotonicMs: timelineStart,
      timelineEndMonotonicMs: timelineEnd,
    })
  }

  manifest.timelineStartMonotonicMs = timelineStart
  manifest.timelineEndMonotonicMs = timelineEnd
  manifest.assets = assets
  manifest.state = recovered ? 'recovered' : manifest.state
  writeManifestAtomic(directory, manifest)

  return {
    meetingId: manifest.meetingId,
    directory,
    manifestPath: join(directory, 'manifest.json'),
    assets,
    recovered,
    stopReason: manifest.stopReason ?? (recovered ? 'RECOVERED_AFTER_CRASH' : 'UNKNOWN'),
  }
}

export function writeManifestAtomic(directory: string, manifest: RecordingManifest): void {
  const target = join(directory, 'manifest.json')
  const temporary = join(directory, 'manifest.json.tmp')
  writeFileSync(temporary, `${JSON.stringify(manifest, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  const descriptor = openSync(temporary, 'r')
  try { fsyncSync(descriptor) } finally { closeSync(descriptor) }
  renameSync(temporary, target)
  try {
    const directoryDescriptor = openSync(directory, 'r')
    try { fsyncSync(directoryDescriptor) } finally { closeSync(directoryDescriptor) }
  } catch {
    // Directory fsync is unavailable on some filesystems; file fsync remains valid.
  }
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}
