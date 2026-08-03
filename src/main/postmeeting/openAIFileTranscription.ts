import { openAsBlob } from 'fs'
import { basename } from 'path'
import type { TranscriptChunk, TranscriptSegment } from './types'

interface TranscriptionResponse {
  text?: unknown
  languages?: unknown
}

export interface OpenAIFileTranscriptionOptions {
  fetchImpl?: typeof fetch
  endpoint?: string
  timeoutMs?: number
}

export class OpenAIFileTranscription {
  private readonly fetchImpl: typeof fetch
  private readonly endpoint: string
  private readonly timeoutMs: number

  constructor(options: OpenAIFileTranscriptionOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch
    this.endpoint = options.endpoint ?? 'https://api.openai.com/v1/audio/transcriptions'
    this.timeoutMs = options.timeoutMs ?? 10 * 60 * 1000
  }

  async transcribe(args: {
    apiKey: string
    chunk: TranscriptChunk
    prompt?: string
    keywords?: string[]
    languages?: string[]
  }): Promise<TranscriptSegment> {
    if (!args.apiKey.trim()) throw new Error('OpenAI API key is required for file transcription')
    const form = new FormData()
    form.set('model', 'gpt-transcribe')
    form.set('file', await openAsBlob(args.chunk.path, { type: 'audio/wav' }), basename(args.chunk.path))
    if (args.prompt?.trim()) form.set('prompt', args.prompt.trim())
    for (const keyword of sanitizeHints(args.keywords)) form.append('keywords[]', keyword)
    for (const language of sanitizeHints(args.languages)) form.append('languages[]', language)

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      const response = await this.fetchImpl(this.endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${args.apiKey}` },
        body: form,
        signal: controller.signal,
      })
      if (!response.ok) {
        throw new Error(`OpenAI transcription request failed with HTTP ${response.status}`)
      }
      const payload = await response.json() as TranscriptionResponse
      if (typeof payload.text !== 'string') {
        throw new Error('OpenAI transcription response did not contain text')
      }
      return {
        source: args.chunk.source,
        startMs: args.chunk.startMs,
        endMs: args.chunk.endMs,
        text: payload.text.trim(),
        languages: parseLanguages(payload.languages),
      }
    } finally {
      clearTimeout(timer)
    }
  }
}

function sanitizeHints(values: string[] | undefined): string[] {
  return (values ?? [])
    .map((value) => value.trim())
    .filter((value) => value.length > 0 && !/[<>\r\n]/.test(value))
}

function parseLanguages(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const languages: string[] = []
  for (const item of value) {
    if (typeof item === 'string') languages.push(item)
    else if (item && typeof item === 'object' && 'code' in item && typeof item.code === 'string') {
      languages.push(item.code)
    }
  }
  return languages
}
