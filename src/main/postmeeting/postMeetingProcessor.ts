import { existsSync, readFileSync, readdirSync } from 'fs'
import { join } from 'path'
import { ConsentLedger } from '../privacy/consentLedger'
import { ArtifactPackService, writeJsonAtomic } from './artifactPackService'
import { OpenAIFileTranscription } from './openAIFileTranscription'
import { OpenAIPostMeetingArtifacts } from './openAIPostMeetingArtifacts'
import {
  cleanupTranscriptionChunks,
  createTranscriptionChunks,
  reconcileTranscript,
} from './transcriptReconciler'
import type {
  FinalTranscript,
  PostMeetingJob,
  RecordingFinalization,
  TranscriptSegment,
} from './types'

export interface PostMeetingProcessorOptions {
  getApiKey: () => string
  transcriber?: OpenAIFileTranscription
  artifactGenerator?: OpenAIPostMeetingArtifacts
  packService?: ArtifactPackService
  consentLedger?: ConsentLedger
  now?: () => number
  maxFileBytes?: number
  onJobUpdated?: (job: PostMeetingJob) => void
  autoStart?: boolean
}

export class PostMeetingProcessor {
  private readonly getApiKey: () => string
  private readonly transcriber: OpenAIFileTranscription
  private readonly artifactGenerator: OpenAIPostMeetingArtifacts
  private readonly packService: ArtifactPackService
  private readonly consentLedger: ConsentLedger
  private readonly now: () => number
  private readonly maxFileBytes?: number
  private readonly onJobUpdated?: (job: PostMeetingJob) => void
  private readonly autoStart: boolean

  constructor(options: PostMeetingProcessorOptions) {
    this.getApiKey = options.getApiKey
    this.transcriber = options.transcriber ?? new OpenAIFileTranscription()
    this.artifactGenerator = options.artifactGenerator ?? new OpenAIPostMeetingArtifacts()
    this.packService = options.packService ?? new ArtifactPackService(options.now)
    this.consentLedger = options.consentLedger ?? new ConsentLedger(options.now)
    this.now = options.now ?? Date.now
    this.maxFileBytes = options.maxFileBytes
    this.onJobUpdated = options.onJobUpdated
    this.autoStart = options.autoStart ?? true
  }

  enqueue(recording: RecordingFinalization): PostMeetingJob {
    const job: PostMeetingJob = {
      version: 1,
      meetingId: recording.meetingId,
      state: 'queued',
      createdAt: this.now(),
      updatedAt: this.now(),
      attempts: 0,
      recording,
      transcriptPath: null,
      packPath: null,
      lastError: null,
    }
    this.writeJob(job)
    if (this.autoStart) {
      queueMicrotask(() => { void this.process(job).catch(() => undefined) })
    }
    return job
  }

  async process(job: PostMeetingJob): Promise<PostMeetingJob> {
    const apiKey = this.getApiKey()
    if (!apiKey) {
      job.state = 'waiting_for_key'
      job.updatedAt = this.now()
      job.lastError = 'OpenAI API key is not configured'
      this.writeJob(job)
      return job
    }

    job.attempts++
    job.updatedAt = this.now()
    job.lastError = null
    job.packPath ??= null
    job.transcriptPath ??= null
    job.state = job.transcriptPath && existsSync(job.transcriptPath)
      ? 'generating_artifacts'
      : 'transcribing'
    this.writeJob(job)
    let prepared: ReturnType<typeof createTranscriptionChunks> | null = null

    try {
      let transcript = this.readTranscript(job.recording.directory)
      if (!transcript) {
        prepared = createTranscriptionChunks({
          directory: job.recording.directory,
          assets: job.recording.assets,
          ...(this.maxFileBytes === undefined ? {} : { maxFileBytes: this.maxFileBytes }),
        })
        const segments: TranscriptSegment[] = []
        for (const chunk of prepared.chunks) {
          segments.push(await this.transcriber.transcribe({ apiKey, chunk }))
        }
        transcript = reconcileTranscript({
          meetingId: job.meetingId,
          segments,
          now: this.now,
        })
        const transcriptPath = join(job.recording.directory, 'transcript.json')
        writeJsonAtomic(transcriptPath, transcript)
        job.transcriptPath = transcriptPath
      }
      job.state = 'generating_artifacts'
      job.updatedAt = this.now()
      this.writeJob(job)
      const artifacts = await this.artifactGenerator.generate({ apiKey, transcript })
      const packPath = this.packService.write({
        recording: job.recording,
        transcript,
        artifacts,
        consent: this.consentLedger.create(job.recording),
      })
      job.state = 'completed'
      job.updatedAt = this.now()
      job.transcriptPath = join(job.recording.directory, 'transcript', 'final.json')
      job.packPath = packPath
      job.lastError = null
      this.writeJob(job)
      return job
    } catch (error) {
      job.state = 'retryable_error'
      job.updatedAt = this.now()
      job.lastError = error instanceof Error ? error.message : String(error)
      this.writeJob(job)
      return job
    } finally {
      if (prepared) cleanupTranscriptionChunks(prepared.root)
    }
  }

  async retry(directory: string): Promise<PostMeetingJob | null> {
    const job = this.readJob(directory)
    if (!job || job.state === 'completed') return job
    return this.process(job)
  }

  async resumePending(baseDirectory: string): Promise<PostMeetingJob[]> {
    if (!existsSync(baseDirectory)) return []
    const jobs: PostMeetingJob[] = []
    for (const entry of readdirSync(baseDirectory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const job = this.readJob(join(baseDirectory, entry.name))
      if (!job || job.state === 'completed') continue
      jobs.push(await this.process(job))
    }
    return jobs
  }

  readTranscript(directory: string): FinalTranscript | null {
    for (const path of [join(directory, 'transcript', 'final.json'), join(directory, 'transcript.json')]) {
      if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf8')) as FinalTranscript
    }
    return null
  }

  private readJob(directory: string): PostMeetingJob | null {
    const path = join(directory, 'postmeeting-job.json')
    if (!existsSync(path)) return null
    const job = JSON.parse(readFileSync(path, 'utf8')) as PostMeetingJob
    job.packPath ??= null
    job.transcriptPath ??= null
    return job
  }

  private writeJob(job: PostMeetingJob): void {
    writeJsonAtomic(join(job.recording.directory, 'postmeeting-job.json'), job)
    this.onJobUpdated?.(job)
  }
}
