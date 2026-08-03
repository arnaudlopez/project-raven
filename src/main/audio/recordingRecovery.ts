import {
  existsSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from 'fs'
import { basename, dirname, join, resolve } from 'path'
import type { RecordingFinalization } from '../postmeeting/types'
import {
  finalizeRecordingDirectory,
  writeManifestAtomic,
  type RecordingManifest,
} from './recordingService'
import type { AudioSource } from './types'
import type { RecordingIndexEntry } from './wavWriter'

export interface RecoveryReport {
  recovered: RecordingFinalization[]
  skipped: string[]
  errors: Array<{ directory: string; error: string }>
}

export async function recoverInterruptedRecordings(
  baseDirectory: string,
  now: () => number = Date.now,
): Promise<RecoveryReport> {
  const report: RecoveryReport = { recovered: [], skipped: [], errors: [] }
  if (!existsSync(baseDirectory)) return report

  for (const entry of readdirSync(baseDirectory, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const directory = join(baseDirectory, entry.name)
    try {
      const manifest = readManifest(directory)
      if (!manifest || !['recording', 'interrupted'].includes(manifest.state)) {
        report.skipped.push(directory)
        continue
      }
      const entries = [
        ...readAndRepairIndex(directory, 'mic', manifest),
        ...readAndRepairIndex(directory, 'system', manifest),
      ]
      manifest.state = 'recovered'
      manifest.finalizedAt = now()
      manifest.stopReason = manifest.stopReason ?? 'RECOVERED_AFTER_CRASH'
      writeManifestAtomic(directory, manifest)
      report.recovered.push(await finalizeRecordingDirectory({
        directory,
        manifest,
        entries,
        recovered: true,
      }))
    } catch (error) {
      report.errors.push({
        directory,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }
  return report
}

export function deleteRecordingDirectory(baseDirectory: string, meetingId: string): boolean {
  const safeMeetingId = meetingId.replace(/[^a-zA-Z0-9_-]/g, '_')
  if (!safeMeetingId || safeMeetingId !== meetingId) return false
  const base = resolve(baseDirectory)
  const target = resolve(base, safeMeetingId)
  if (dirname(target) !== base || basename(target) !== safeMeetingId || !existsSync(target)) return false
  rmSync(target, { recursive: true, force: false })
  return true
}

function readManifest(directory: string): RecordingManifest | null {
  const path = join(directory, 'manifest.json')
  if (!existsSync(path)) return null
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<RecordingManifest>
  if (parsed.version !== 2 || typeof parsed.meetingId !== 'string' || !parsed.tracks) return null
  return parsed as RecordingManifest
}

function readAndRepairIndex(
  directory: string,
  source: AudioSource,
  manifest: RecordingManifest,
): RecordingIndexEntry[] {
  const track = manifest.tracks[source]
  const indexPath = join(directory, track.indexFile)
  const rawPath = join(directory, track.rawFile)
  if (!existsSync(indexPath) || !existsSync(rawPath)) return []
  const rawSize = statSync(rawPath).size
  const valid: RecordingIndexEntry[] = []
  let expectedOffset = 0

  for (const line of readFileSync(indexPath, 'utf8').split('\n')) {
    if (!line.trim()) continue
    let candidate: RecordingIndexEntry
    try {
      candidate = JSON.parse(line) as RecordingIndexEntry
    } catch {
      break
    }
    if (
      candidate.source !== source
      || !Number.isSafeInteger(candidate.sequence)
      || !Number.isFinite(candidate.capturedAtMonotonicMs)
      || candidate.offset !== expectedOffset
      || !Number.isSafeInteger(candidate.bytes)
      || candidate.bytes < 0
      || candidate.offset + candidate.bytes > rawSize
    ) {
      break
    }
    valid.push(candidate)
    expectedOffset += candidate.bytes
  }

  if (rawSize !== expectedOffset) truncateSync(rawPath, expectedOffset)
  const repaired = valid.map((entry) => JSON.stringify(entry)).join('\n')
  writeFileSync(indexPath, repaired ? `${repaired}\n` : '', { encoding: 'utf8', mode: 0o600 })
  track.frames = valid.length
  track.rawBytes = expectedOffset
  track.firstCapturedAtMonotonicMs = valid[0]?.capturedAtMonotonicMs ?? null
  track.lastCapturedAtMonotonicMs = valid.length > 0
    ? valid[valid.length - 1].capturedAtMonotonicMs
    : null
  track.firstSequence = valid[0]?.sequence ?? null
  track.lastSequence = valid.length > 0 ? valid[valid.length - 1].sequence : null
  return valid
}
