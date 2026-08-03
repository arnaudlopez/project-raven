import {
  closeSync,
  mkdirSync,
  openSync,
  readSync,
  rmSync,
  writeSync,
} from 'fs'
import { join } from 'path'
import { createWavHeader } from '../audio/wavWriter'
import type {
  AudioAsset,
  FinalTranscript,
  TranscriptChunk,
  TranscriptSegment,
} from './types'

const WAV_HEADER_BYTES = 44
const BYTES_PER_SECOND = 16000 * 2
const DEFAULT_MAX_FILE_BYTES = 24 * 1024 * 1024

export function createTranscriptionChunks(args: {
  directory: string
  assets: AudioAsset[]
  maxFileBytes?: number
}): { root: string; chunks: TranscriptChunk[] } {
  const root = join(args.directory, 'transcription-chunks')
  rmSync(root, { recursive: true, force: true })
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const maxFileBytes = Math.max(1024, args.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES)
  const maxDataBytes = Math.floor((maxFileBytes - WAV_HEADER_BYTES) / 2) * 2
  const chunks: TranscriptChunk[] = []

  for (const source of ['mic', 'system'] as const) {
    const asset = args.assets.find((candidate) => candidate.track === source)
    if (!asset || asset.bytes <= WAV_HEADER_BYTES) continue
    const totalDataBytes = asset.bytes - WAV_HEADER_BYTES
    let dataOffset = 0
    let index = 0
    while (dataOffset < totalDataBytes) {
      const bytes = Math.min(maxDataBytes, totalDataBytes - dataOffset)
      const path = join(root, `${source}-${String(index).padStart(4, '0')}.wav`)
      copyWavRange(asset.path, path, dataOffset, bytes)
      chunks.push({
        source,
        index,
        startMs: (dataOffset / BYTES_PER_SECOND) * 1000,
        endMs: ((dataOffset + bytes) / BYTES_PER_SECOND) * 1000,
        path,
      })
      dataOffset += bytes
      index++
    }
  }
  return { root, chunks }
}

export function cleanupTranscriptionChunks(root: string): void {
  rmSync(root, { recursive: true, force: true })
}

export function reconcileTranscript(args: {
  meetingId: string
  segments: TranscriptSegment[]
  now?: () => number
}): FinalTranscript {
  const ordered = args.segments
    .filter((segment) => segment.text.trim().length > 0)
    .sort((left, right) => left.startMs - right.startMs || sourceOrder(left.source) - sourceOrder(right.source))
  const text = ordered
    .map((segment) => `[${formatTime(segment.startMs)}] ${segment.source === 'mic' ? 'Moi' : 'Système'} : ${segment.text}`)
    .join('\n')
  return {
    version: 1,
    meetingId: args.meetingId,
    model: 'gpt-transcribe',
    createdAt: (args.now ?? Date.now)(),
    segments: ordered,
    text,
  }
}

function copyWavRange(sourcePath: string, targetPath: string, dataOffset: number, bytes: number): void {
  const source = openSync(sourcePath, 'r')
  const target = openSync(targetPath, 'wx', 0o600)
  const buffer = Buffer.allocUnsafe(Math.min(1024 * 1024, Math.max(2, bytes)))
  try {
    writeSync(target, createWavHeader(bytes))
    let copied = 0
    while (copied < bytes) {
      const length = Math.min(buffer.length, bytes - copied)
      const read = readSync(source, buffer, 0, length, WAV_HEADER_BYTES + dataOffset + copied)
      if (read <= 0) throw new Error(`Unexpected end of WAV file ${sourcePath}`)
      writeSync(target, buffer, 0, read)
      copied += read
    }
  } finally {
    closeSync(source)
    closeSync(target)
  }
}

function sourceOrder(source: 'mic' | 'system'): number {
  return source === 'system' ? 0 : 1
}

function formatTime(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000))
  const minutes = Math.floor(seconds / 60)
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}
