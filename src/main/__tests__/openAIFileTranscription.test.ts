import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWavHeader } from '../audio/wavWriter'
import { OpenAIFileTranscription } from '../postmeeting/openAIFileTranscription'

describe('OpenAIFileTranscription', () => {
  let directory: string
  let wavPath: string

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'raven-file-transcription-'))
    wavPath = join(directory, 'chunk.wav')
    writeFileSync(wavPath, Buffer.concat([createWavHeader(640), Buffer.alloc(640)]))
  })

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true })
  })

  it('uses only gpt-transcribe and returns the local chunk timeline', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = init?.body as FormData
      expect(body.get('model')).toBe('gpt-transcribe')
      expect(body.get('prompt')).toBe('Réunion produit')
      expect(body.getAll('languages[]')).toEqual(['fr'])
      expect(body.getAll('keywords[]')).toEqual(['Raven'])
      expect(body.get('file')).toBeInstanceOf(Blob)
      return new Response(JSON.stringify({ text: 'Bonjour.', languages: [{ code: 'fr' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })
    const transcriber = new OpenAIFileTranscription({ fetchImpl: fetchMock as typeof fetch })
    const result = await transcriber.transcribe({
      apiKey: 'test-only-key',
      chunk: { source: 'mic', index: 0, startMs: 1000, endMs: 1020, path: wavPath },
      prompt: 'Réunion produit',
      languages: ['fr'],
      keywords: ['Raven'],
    })
    expect(result).toEqual({
      source: 'mic', startMs: 1000, endMs: 1020, text: 'Bonjour.', languages: ['fr'],
    })
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://api.openai.com/v1/audio/transcriptions')
  })

  it('reports only the HTTP status when OpenAI rejects the upload', async () => {
    const transcriber = new OpenAIFileTranscription({
      fetchImpl: vi.fn(async () => new Response('sensitive upstream body', { status: 429 })) as typeof fetch,
    })
    await expect(transcriber.transcribe({
      apiKey: 'test-only-key',
      chunk: { source: 'system', index: 0, startMs: 0, endMs: 20, path: wavPath },
    })).rejects.toThrow('HTTP 429')
  })
})
