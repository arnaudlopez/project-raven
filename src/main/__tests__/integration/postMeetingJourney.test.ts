import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createWavHeader, sha256File } from '../../audio/wavWriter'
import { PostMeetingProcessor } from '../../postmeeting/postMeetingProcessor'
import { RetentionService } from '../../privacy/retentionService'
import type { OpenAIFileTranscription } from '../../postmeeting/openAIFileTranscription'
import type { OpenAIPostMeetingArtifacts } from '../../postmeeting/openAIPostMeetingArtifacts'

describe('post-meeting journey', () => {
  let directory = ''
  afterEach(() => { if (directory) rmSync(directory, { recursive: true, force: true }) })

  it('turns a finalized Recording into a readable pack without Shadow artifacts', async () => {
    const base = mkdtempSync(join(tmpdir(), 'raven-journey-'))
    directory = base
    const meetingDirectory = join(base, 'meeting-journey')
    const micPath = join(meetingDirectory, 'mic.wav')
    const systemPath = join(meetingDirectory, 'system.wav')
    await Promise.resolve().then(async () => {
      const { mkdirSync } = await import('fs')
      mkdirSync(meetingDirectory, { recursive: true })
      writeFileSync(micPath, Buffer.concat([createWavHeader(640), Buffer.alloc(640)]))
      writeFileSync(systemPath, Buffer.concat([createWavHeader(640), Buffer.alloc(640)]))
    })
    const processor = new PostMeetingProcessor({
      getApiKey: () => 'test-only-key',
      transcriber: { transcribe: vi.fn(async ({ chunk }) => ({ source: chunk.source, startMs: chunk.startMs, endMs: chunk.endMs, text: chunk.source === 'mic' ? 'Je prépare le prototype.' : 'Validons le test vendredi.', languages: ['fr'] })) } as OpenAIFileTranscription,
      artifactGenerator: { generate: vi.fn(async () => ({ version: 1, model: 'test', createdAt: 2, title: 'Test du prototype', summary: 'Le test est validé.', keyPoints: ['Prototype à préparer'], decisions: [{ id: 'decision-1', text: 'Tester vendredi.', sourceSegmentIndexes: [0] }], actions: [{ id: 'action-1', text: 'Préparer le prototype.', owner: null, dueDate: null, status: 'open', sourceSegmentIndexes: [1] }] })) } as unknown as OpenAIPostMeetingArtifacts,
      now: () => 10,
      autoStart: false,
    })
    const job = await processor.process(processor.enqueue({
      meetingId: 'meeting-journey', directory: meetingDirectory, manifestPath: join(meetingDirectory, 'manifest.json'), recovered: false, stopReason: 'USER_DISABLED', assets: [
        { track: 'mic', path: micPath, codec: 'wav_pcm_s16le', sampleRate: 16000, channels: 1, durationMs: 20, bytes: 684, sha256: await sha256File(micPath), timelineStartMonotonicMs: 0, timelineEndMonotonicMs: 20 },
        { track: 'system', path: systemPath, codec: 'wav_pcm_s16le', sampleRate: 16000, channels: 1, durationMs: 20, bytes: 684, sha256: await sha256File(systemPath), timelineStartMonotonicMs: 0, timelineEndMonotonicMs: 20 },
      ],
    }))
    expect(job.state).toBe('completed')
    const view = new RetentionService(base).read('meeting-journey')
    expect(view?.artifacts?.actions[0].owner).toBeNull()
    expect(view?.manifest?.privacy).toMatchObject({ coachFramesPersisted: false, remoteProcessing: 'openai_only' })
  })
})
