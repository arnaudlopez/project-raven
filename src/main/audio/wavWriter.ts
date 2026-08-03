import { createHash } from 'crypto'
import {
  closeSync,
  createReadStream,
  fstatSync,
  fsyncSync,
  ftruncateSync,
  openSync,
  readSync,
  renameSync,
  statSync,
  writeSync,
} from 'fs'
import type { AudioSource } from './types'

export interface RecordingIndexEntry {
  source: AudioSource
  sequence: number
  capturedAtMonotonicMs: number
  offset: number
  bytes: number
}

interface RenderInput {
  targetPath: string
  rawFiles: Record<AudioSource, string>
  entries: RecordingIndexEntry[]
  timelineStartMonotonicMs: number | null
  timelineEndMonotonicMs?: number | null
  sampleRate?: 16000
  mix: boolean
}

const WAV_HEADER_BYTES = 44
const BYTES_PER_SAMPLE = 2

export function calculateTimelineEnd(
  entries: RecordingIndexEntry[],
  timelineStartMonotonicMs: number | null,
  sampleRate = 16000,
): number | null {
  if (timelineStartMonotonicMs === null || entries.length === 0) return null
  let end = timelineStartMonotonicMs
  for (const entry of entries) {
    const durationMs = (entry.bytes / BYTES_PER_SAMPLE / sampleRate) * 1000
    end = Math.max(end, entry.capturedAtMonotonicMs + durationMs)
  }
  return end
}

export function renderTimelineWav(input: RenderInput): {
  durationMs: number
  timelineEndMonotonicMs: number | null
} {
  const sampleRate = input.sampleRate ?? 16000
  const timelineEnd = input.timelineEndMonotonicMs === undefined
    ? calculateTimelineEnd(input.entries, input.timelineStartMonotonicMs, sampleRate)
    : input.timelineEndMonotonicMs
  const durationMs = input.timelineStartMonotonicMs === null || timelineEnd === null
    ? 0
    : Math.max(0, timelineEnd - input.timelineStartMonotonicMs)
  const dataBytes = Math.ceil((durationMs / 1000) * sampleRate) * BYTES_PER_SAMPLE
  const temporaryPath = `${input.targetPath}.tmp`
  const output = openSync(temporaryPath, 'w+', 0o600)
  const rawDescriptors: Partial<Record<AudioSource, number>> = {}

  try {
    ftruncateSync(output, WAV_HEADER_BYTES + dataBytes)
    writeSync(output, createWavHeader(dataBytes, sampleRate), 0, WAV_HEADER_BYTES, 0)

    for (const source of ['mic', 'system'] as const) {
      rawDescriptors[source] = openSync(input.rawFiles[source], 'r')
    }

    const ordered = [...input.entries].sort((left, right) =>
      left.capturedAtMonotonicMs - right.capturedAtMonotonicMs
      || left.sequence - right.sequence
    )
    for (const entry of ordered) {
      if (input.timelineStartMonotonicMs === null || entry.bytes <= 0) continue
      const raw = Buffer.allocUnsafe(entry.bytes)
      const descriptor = rawDescriptors[entry.source]
      if (descriptor === undefined) throw new Error(`Missing raw descriptor for ${entry.source}`)
      const bytesRead = readSync(descriptor, raw, 0, entry.bytes, entry.offset)
      if (bytesRead !== entry.bytes) {
        throw new Error(`Incomplete ${entry.source} frame at offset ${entry.offset}`)
      }
      const sampleOffset = Math.max(0, Math.round(
        ((entry.capturedAtMonotonicMs - input.timelineStartMonotonicMs) / 1000) * sampleRate,
      ))
      const outputOffset = WAV_HEADER_BYTES + sampleOffset * BYTES_PER_SAMPLE
      if (!input.mix) {
        writeSync(output, raw, 0, raw.length, outputOffset)
        continue
      }

      const current = Buffer.alloc(raw.length)
      readSync(output, current, 0, current.length, outputOffset)
      mixPcm16(current, raw)
      writeSync(output, current, 0, current.length, outputOffset)
    }

    fsyncSync(output)
  } finally {
    for (const descriptor of Object.values(rawDescriptors)) {
      if (descriptor === undefined) continue
      try { closeSync(descriptor) } catch { /* best effort */ }
    }
    closeSync(output)
  }
  renameSync(temporaryPath, input.targetPath)
  return { durationMs, timelineEndMonotonicMs: timelineEnd }
}

export async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256')
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(path)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', resolve)
  })
  return hash.digest('hex')
}

export function wavFileBytes(path: string): number {
  return statSync(path).size
}

export function wavDataBytes(path: string): number {
  const descriptor = openSync(path, 'r')
  try {
    return Math.max(0, fstatSync(descriptor).size - WAV_HEADER_BYTES)
  } finally {
    closeSync(descriptor)
  }
}

export function createWavHeader(dataBytes: number, sampleRate = 16000): Buffer {
  const header = Buffer.alloc(WAV_HEADER_BYTES)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + dataBytes, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * BYTES_PER_SAMPLE, 28)
  header.writeUInt16LE(BYTES_PER_SAMPLE, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(dataBytes, 40)
  return header
}

function mixPcm16(target: Buffer, addition: Buffer): void {
  const length = Math.min(target.length, addition.length) - 1
  for (let offset = 0; offset < length; offset += BYTES_PER_SAMPLE) {
    const mixed = target.readInt16LE(offset) + addition.readInt16LE(offset)
    target.writeInt16LE(Math.max(-32768, Math.min(32767, mixed)), offset)
  }
}
