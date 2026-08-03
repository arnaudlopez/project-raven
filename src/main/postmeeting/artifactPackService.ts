import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'fs'
import { dirname, join } from 'path'
import type { ConsentLedgerEntry } from '../privacy/types'
import type {
  FinalTranscript,
  PostMeetingArtifacts,
  PostMeetingPackManifest,
  PostMeetingPackView,
  PostMeetingJob,
  RecordingFinalization,
} from './types'

export class ArtifactPackService {
  constructor(private readonly now: () => number = Date.now) {}

  write(args: {
    recording: RecordingFinalization
    transcript: FinalTranscript
    artifacts: PostMeetingArtifacts
    consent: ConsentLedgerEntry
  }): string {
    const { recording, transcript, artifacts, consent } = args
    const transcriptDirectory = join(recording.directory, 'transcript')
    mkdirSync(transcriptDirectory, { recursive: true, mode: 0o700 })
    chmodSync(recording.directory, 0o700)
    chmodSync(transcriptDirectory, 0o700)

    const files = {
      consent: 'consent.json',
      transcriptJson: 'transcript/final.json',
      transcriptMarkdown: 'transcript/final.md',
      summaryMarkdown: 'summary.md',
      decisionsJson: 'decisions.json',
      actionsJson: 'actions.json',
    }
    writeJsonAtomic(join(recording.directory, files.consent), consent)
    writeJsonAtomic(join(recording.directory, files.transcriptJson), transcript)
    writeTextAtomic(join(recording.directory, files.transcriptMarkdown), renderTranscriptMarkdown(transcript))
    writeTextAtomic(join(recording.directory, files.summaryMarkdown), renderSummaryMarkdown(artifacts))
    writeJsonAtomic(join(recording.directory, files.decisionsJson), artifacts.decisions)
    writeJsonAtomic(join(recording.directory, files.actionsJson), artifacts.actions)
    writeJsonAtomic(join(recording.directory, 'artifacts.json'), artifacts)

    const timestamp = this.now()
    const manifest: PostMeetingPackManifest = {
      version: 1,
      meetingId: recording.meetingId,
      state: 'completed',
      createdAt: timestamp,
      updatedAt: timestamp,
      recording: {
        recovered: recording.recovered,
        stopReason: recording.stopReason,
        assets: recording.assets.map(({ path: _path, ...asset }) => asset),
      },
      files,
      privacy: {
        retention: 'until_manual_deletion',
        coachFramesPersisted: false,
        remoteProcessing: 'openai_only',
      },
    }
    const packPath = join(recording.directory, 'pack.json')
    writeJsonAtomic(packPath, manifest)
    return packPath
  }

  read(directory: string): Pick<PostMeetingPackView, 'transcript' | 'artifacts' | 'manifest'> {
    return {
      transcript: readJson<FinalTranscript>(join(directory, 'transcript', 'final.json')),
      artifacts: readJson<PostMeetingArtifacts>(join(directory, 'artifacts.json')),
      manifest: readJson<PostMeetingPackManifest>(join(directory, 'pack.json')),
    }
  }
}

export function writeJsonAtomic(path: string, value: unknown): void {
  writeTextAtomic(path, `${JSON.stringify(value, null, 2)}\n`)
}

export function writeTextAtomic(path: string, value: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const temporary = `${path}.tmp`
  writeFileSync(temporary, value, { encoding: 'utf8', mode: 0o600 })
  const descriptor = openSync(temporary, 'r')
  try { fsyncSync(descriptor) } finally { closeSync(descriptor) }
  renameSync(temporary, path)
  chmodSync(path, 0o600)
}

export function readPostMeetingJob(directory: string): PostMeetingJob | null {
  return readJson<PostMeetingJob>(join(directory, 'postmeeting-job.json'))
}

function readJson<T>(path: string): T | null {
  if (!existsSync(path)) return null
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

function renderTranscriptMarkdown(transcript: FinalTranscript): string {
  const lines = transcript.segments.map((segment, index) => (
    `- **${formatTime(segment.startMs)} · ${segment.source === 'mic' ? 'Moi' : 'Système'} · segment ${index}** — ${segment.text}`
  ))
  return `# Transcription\n\n${lines.join('\n')}\n`
}

function renderSummaryMarkdown(artifacts: PostMeetingArtifacts): string {
  const decisions = artifacts.decisions.length
    ? artifacts.decisions.map((item) => `- ${item.text}${provenance(item.sourceSegmentIndexes)}`).join('\n')
    : '- Aucune décision explicite détectée.'
  const actions = artifacts.actions.length
    ? artifacts.actions.map((item) => `- [ ] ${item.text} — responsable : ${item.owner ?? 'non défini'} ; échéance : ${item.dueDate ?? 'non définie'}${provenance(item.sourceSegmentIndexes)}`).join('\n')
    : '- Aucune action explicite détectée.'
  const keyPoints = artifacts.keyPoints.length
    ? artifacts.keyPoints.map((item) => `- ${item}`).join('\n')
    : '- Aucun point clé.'
  return `# ${artifacts.title}\n\n## Résumé\n\n${artifacts.summary}\n\n## Points clés\n\n${keyPoints}\n\n## Décisions\n\n${decisions}\n\n## Actions\n\n${actions}\n`
}

function provenance(indexes: number[]): string {
  return indexes.length ? ` _(segments ${indexes.join(', ')})_` : ''
}

function formatTime(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000))
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}
