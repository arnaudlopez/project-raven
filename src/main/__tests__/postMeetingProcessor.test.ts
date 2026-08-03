import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWavHeader, sha256File } from '../audio/wavWriter'
import { PostMeetingProcessor } from '../postmeeting/postMeetingProcessor'
import type { OpenAIFileTranscription } from '../postmeeting/openAIFileTranscription'
import type { OpenAIPostMeetingArtifacts } from '../postmeeting/openAIPostMeetingArtifacts'
import type { AudioAsset, RecordingFinalization } from '../postmeeting/types'

describe('PostMeetingProcessor', () => {
  let directory: string
  let recording: RecordingFinalization

  beforeEach(async () => {
    directory = mkdtempSync(join(tmpdir(), 'raven-postmeeting-'))
    const mic = await asset(directory, 'mic', 1024)
    const system = await asset(directory, 'system', 1024)
    const mix = await asset(directory, 'mix', 1024)
    recording = {
      meetingId: 'meeting-1',
      directory,
      manifestPath: join(directory, 'manifest.json'),
      assets: [mic, system, mix],
      recovered: false,
      stopReason: 'USER_DISABLED',
    }
  })

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true })
  })

  it('writes a local job first, chunks both sources and completes a reconciled transcript', async () => {
    const transcribe = vi.fn(async ({ chunk }: { chunk: { source: 'mic' | 'system'; startMs: number; endMs: number } }) => ({
      source: chunk.source,
      startMs: chunk.startMs,
      endMs: chunk.endMs,
      text: chunk.source === 'mic' ? 'Ma réponse.' : 'La question.',
      languages: ['fr'],
    }))
    const processor = new PostMeetingProcessor({
      getApiKey: () => 'test-only-key',
      transcriber: { transcribe } as unknown as OpenAIFileTranscription,
      artifactGenerator: artifactGenerator() as unknown as OpenAIPostMeetingArtifacts,
      maxFileBytes: 300,
      now: () => 1234,
      autoStart: false,
    })
    const queued = processor.enqueue(recording)
    expect(queued.state).toBe('queued')
    expect(existsSync(join(directory, 'postmeeting-job.json'))).toBe(true)
    const completed = await processor.process(queued)
    expect(completed.state).toBe('completed')
    expect(transcribe.mock.calls.length).toBeGreaterThan(2)
    expect(existsSync(join(directory, 'transcription-chunks'))).toBe(false)
    const transcript = JSON.parse(readFileSync(join(directory, 'transcript.json'), 'utf8'))
    expect(transcript.model).toBe('gpt-transcribe')
    expect(transcript.text).toContain('Système : La question.')
    expect(transcript.text).toContain('Moi : Ma réponse.')
    expect(existsSync(join(directory, 'pack.json'))).toBe(true)
    expect(existsSync(join(directory, 'summary.md'))).toBe(true)
    expect(existsSync(join(directory, 'transcript', 'final.json'))).toBe(true)
  })

  it('keeps source audio and a retryable job when the API fails', async () => {
    const processor = new PostMeetingProcessor({
      getApiKey: () => 'test-only-key',
      transcriber: {
        transcribe: vi.fn(async () => { throw new Error('HTTP 503') }),
      } as unknown as OpenAIFileTranscription,
      autoStart: false,
    })
    const result = await processor.process(processor.enqueue(recording))
    expect(result.state).toBe('retryable_error')
    expect(existsSync(recording.assets[0].path)).toBe(true)
    expect(existsSync(join(directory, 'transcription-chunks'))).toBe(false)
    expect(existsSync(join(directory, 'transcript.json'))).toBe(false)
  })

  it('reuses the durable transcript when artifact generation is retried', async () => {
    const transcribe = vi.fn(async ({ chunk }: { chunk: { source: 'mic' | 'system'; startMs: number; endMs: number } }) => ({
      source: chunk.source, startMs: chunk.startMs, endMs: chunk.endMs, text: 'Texte durable.', languages: ['fr'],
    }))
    const artifacts = artifactGenerator()
    artifacts.generate.mockRejectedValueOnce(new Error('OpenAI HTTP 503'))
    const processor = new PostMeetingProcessor({
      getApiKey: () => 'test-only-key',
      transcriber: { transcribe } as unknown as OpenAIFileTranscription,
      artifactGenerator: artifacts as unknown as OpenAIPostMeetingArtifacts,
      autoStart: false,
    })
    const first = await processor.process(processor.enqueue(recording))
    expect(first.state).toBe('retryable_error')
    expect(existsSync(join(directory, 'transcript.json'))).toBe(true)
    const calls = transcribe.mock.calls.length
    const second = await processor.retry(directory)
    expect(second?.state).toBe('completed')
    expect(transcribe).toHaveBeenCalledTimes(calls)
    expect(artifacts.generate).toHaveBeenCalledTimes(2)
  })

  it('waits locally when no OpenAI key is available', async () => {
    const processor = new PostMeetingProcessor({ getApiKey: () => '', autoStart: false })
    const result = await processor.process(processor.enqueue(recording))
    expect(result.state).toBe('waiting_for_key')
    expect(existsSync(join(directory, 'transcription-chunks'))).toBe(false)
  })
})

function artifactGenerator() {
  return {
    generate: vi.fn(async () => ({
      version: 1 as const,
      model: 'test-model',
      createdAt: 1234,
      title: 'Réunion test',
      summary: 'Résumé fidèle.',
      keyPoints: ['Point clé'],
      decisions: [{ id: 'decision-1', text: 'Décision', sourceSegmentIndexes: [0] }],
      actions: [{ id: 'action-1', text: 'Action', owner: null, dueDate: null, status: 'open' as const, sourceSegmentIndexes: [1] }],
    })),
  }
}

async function asset(
  directory: string,
  track: 'mic' | 'system' | 'mix',
  dataBytes: number,
): Promise<AudioAsset> {
  const path = join(directory, `${track}.wav`)
  writeFileSync(path, Buffer.concat([createWavHeader(dataBytes), Buffer.alloc(dataBytes)]))
  return {
    track,
    path,
    codec: 'wav_pcm_s16le',
    sampleRate: 16000,
    channels: 1,
    durationMs: dataBytes / 32,
    bytes: dataBytes + 44,
    sha256: await sha256File(path),
    timelineStartMonotonicMs: 0,
    timelineEndMonotonicMs: dataBytes / 32,
  }
}
