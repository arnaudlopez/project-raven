import type { AudioSource } from '../audio/types'

export type AudioAssetTrack = AudioSource | 'mix'

export interface AudioAsset {
  track: AudioAssetTrack
  path: string
  codec: 'wav_pcm_s16le'
  sampleRate: 16000
  channels: 1
  durationMs: number
  bytes: number
  sha256: string
  timelineStartMonotonicMs: number | null
  timelineEndMonotonicMs: number | null
}

export interface RecordingFinalization {
  meetingId: string
  directory: string
  manifestPath: string
  assets: AudioAsset[]
  recovered: boolean
  stopReason: string
}

export interface TranscriptChunk {
  source: AudioSource
  index: number
  startMs: number
  endMs: number
  path: string
}

export interface TranscriptSegment {
  source: AudioSource
  startMs: number
  endMs: number
  text: string
  languages: string[]
}

export interface FinalTranscript {
  version: 1
  meetingId: string
  model: 'gpt-transcribe'
  createdAt: number
  segments: TranscriptSegment[]
  text: string
}

export interface PostMeetingDecision {
  id: string
  text: string
  sourceSegmentIndexes: number[]
}

export interface PostMeetingAction {
  id: string
  text: string
  owner: string | null
  dueDate: string | null
  status: 'open'
  sourceSegmentIndexes: number[]
}

export interface PostMeetingArtifacts {
  version: 1
  model: string
  createdAt: number
  title: string
  summary: string
  keyPoints: string[]
  decisions: PostMeetingDecision[]
  actions: PostMeetingAction[]
}

export interface PostMeetingPackManifest {
  version: 1
  meetingId: string
  state: 'completed'
  createdAt: number
  updatedAt: number
  recording: {
    recovered: boolean
    stopReason: string
    assets: Array<Omit<AudioAsset, 'path'>>
  }
  files: {
    consent: string
    transcriptJson: string
    transcriptMarkdown: string
    summaryMarkdown: string
    decisionsJson: string
    actionsJson: string
  }
  privacy: {
    retention: 'until_manual_deletion'
    coachFramesPersisted: false
    remoteProcessing: 'openai_only'
  }
}

export interface PostMeetingPackSummary {
  meetingId: string
  state: PostMeetingJobState
  createdAt: number
  updatedAt: number
  attempts: number
  title: string | null
  hasTranscript: boolean
  hasPack: boolean
  lastError: string | null
}

export interface PostMeetingPackView extends PostMeetingPackSummary {
  transcript: FinalTranscript | null
  artifacts: PostMeetingArtifacts | null
  manifest: PostMeetingPackManifest | null
}

export type PostMeetingJobState =
  | 'queued'
  | 'transcribing'
  | 'generating_artifacts'
  | 'completed'
  | 'waiting_for_key'
  | 'retryable_error'

export interface PostMeetingJob {
  version: 1
  meetingId: string
  state: PostMeetingJobState
  createdAt: number
  updatedAt: number
  attempts: number
  recording: RecordingFinalization
  transcriptPath: string | null
  packPath: string | null
  lastError: string | null
}
