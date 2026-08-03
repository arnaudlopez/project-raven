import { cpSync, existsSync, mkdirSync, readdirSync } from 'fs'
import { basename, dirname, join, resolve } from 'path'
import { deleteRecordingDirectory } from '../audio/recordingRecovery'
import { ArtifactPackService, readPostMeetingJob } from '../postmeeting/artifactPackService'
import type { PostMeetingPackSummary, PostMeetingPackView } from '../postmeeting/types'

export class RetentionService {
  constructor(
    private readonly baseDirectory: string,
    private readonly packs: ArtifactPackService = new ArtifactPackService(),
  ) {}

  list(): PostMeetingPackSummary[] {
    if (!existsSync(this.baseDirectory)) return []
    const items: PostMeetingPackSummary[] = []
    for (const entry of readdirSync(this.baseDirectory, { withFileTypes: true })) {
      if (!entry.isDirectory() || !isSafeMeetingId(entry.name)) continue
      const directory = join(this.baseDirectory, entry.name)
      const job = readPostMeetingJob(directory)
      if (!job || job.meetingId !== entry.name) continue
      const artifacts = this.packs.read(directory).artifacts
      items.push({
        meetingId: job.meetingId,
        state: job.state,
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
        attempts: job.attempts,
        title: artifacts?.title ?? null,
        hasTranscript: Boolean(job.transcriptPath),
        hasPack: Boolean(job.packPath),
        lastError: job.lastError,
      })
    }
    return items.sort((left, right) => right.createdAt - left.createdAt)
  }

  read(meetingId: string): PostMeetingPackView | null {
    const directory = this.resolveMeeting(meetingId)
    if (!directory) return null
    const job = readPostMeetingJob(directory)
    if (!job || job.meetingId !== meetingId) return null
    const content = this.packs.read(directory)
    return {
      meetingId,
      state: job.state,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      attempts: job.attempts,
      title: content.artifacts?.title ?? null,
      hasTranscript: Boolean(job.transcriptPath),
      hasPack: Boolean(job.packPath),
      lastError: job.lastError,
      ...content,
    }
  }

  export(meetingId: string, selectedDirectory: string): string | null {
    const source = this.resolveMeeting(meetingId)
    if (!source || !selectedDirectory || !existsSync(selectedDirectory)) return null
    const target = join(resolve(selectedDirectory), `Raven-${meetingId}`)
    mkdirSync(target, { recursive: false, mode: 0o700 })
    for (const file of ['consent.json', 'pack.json', 'artifacts.json', 'summary.md', 'decisions.json', 'actions.json', 'transcript']) {
      const candidate = join(source, file)
      if (existsSync(candidate)) cpSync(candidate, join(target, file), { recursive: true, errorOnExist: true })
    }
    return target
  }

  delete(meetingId: string, confirmed: boolean): boolean {
    if (!confirmed || !this.resolveMeeting(meetingId)) return false
    return deleteRecordingDirectory(this.baseDirectory, meetingId)
  }

  private resolveMeeting(meetingId: string): string | null {
    if (!isSafeMeetingId(meetingId)) return null
    const base = resolve(this.baseDirectory)
    const candidate = resolve(base, meetingId)
    if (dirname(candidate) !== base || basename(candidate) !== meetingId || !existsSync(candidate)) return null
    return candidate
  }
}

function isSafeMeetingId(value: string): boolean {
  return /^[a-zA-Z0-9_-]+$/.test(value)
}
