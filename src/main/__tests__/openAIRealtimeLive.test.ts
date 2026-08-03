import { execFileSync } from 'child_process'
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  OpenAIRealtimeClient,
  type RealtimeServerEvent,
} from '../realtime/openAIRealtimeClient'
import { ShadowOrchestrator } from '../realtime/shadowOrchestrator'

const liveEnabled = process.env.OPENAI_LIVE_TEST === '1'
const apiKey = process.env.OPENAI_API_KEY?.trim() ?? ''
const canRun = liveEnabled && Boolean(apiKey) && process.platform === 'darwin'

function pcmDataFromWav(wav: Buffer): Buffer {
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Generated fixture is not a WAV file')
  }
  let offset = 12
  while (offset + 8 <= wav.byteLength) {
    const id = wav.toString('ascii', offset, offset + 4)
    const length = wav.readUInt32LE(offset + 4)
    if (id === 'data') return Buffer.from(wav.subarray(offset + 8, offset + 8 + length))
    offset += 8 + length + (length % 2)
  }
  throw new Error('Generated WAV fixture has no data chunk')
}

function generatedSpeechFixture(directory: string): Buffer {
  const aiff = join(directory, 'fixture.aiff')
  const wav = join(directory, 'fixture.wav')
  execFileSync('/usr/bin/say', [
    '-v', 'Thomas',
    '-o', aiff,
    'Bonjour. Peux-tu me proposer une réponse brève et professionnelle pour confirmer le prochain rendez-vous ?',
  ], { stdio: 'ignore' })
  execFileSync('/usr/bin/afconvert', [
    '-f', 'WAVE',
    '-d', 'LEI16@24000',
    '-c', '1',
    aiff,
    wav,
  ], { stdio: 'ignore' })
  return pcmDataFromWav(readFileSync(wav))
}

function waitFor<T>(register: (resolve: (value: T) => void) => void, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Live Realtime proof timed out after ${timeoutMs} ms`)), timeoutMs)
    register((value) => {
      clearTimeout(timeout)
      resolve(value)
    })
  })
}

describe.skipIf(!canRun)('OpenAI Realtime live opt-in proof', () => {
  let directory: string

  beforeAll(() => {
    directory = mkdtempSync(join(tmpdir(), 'raven-openai-live-'))
  })

  afterAll(() => {
    rmSync(directory, { recursive: true, force: true })
  })

  it('streams 24 kHz speech, produces text-only ghost output and exposes no audio event', async () => {
    const client = new OpenAIRealtimeClient({ connectTimeoutMs: 15_000 })
    const eventTypes: string[] = []
    const protocolErrors: string[] = []
    let cumulativeText = ''
    let firstDeltaAt: number | null = null
    let speechSentAt = 0

    const unsubscribeEvents = client.onEvent((event: RealtimeServerEvent) => {
      eventTypes.push(event.type)
      if (event.type === 'error') {
        const error = event.error as { code?: string; message?: string } | undefined
        protocolErrors.push(`${error?.code ?? 'unknown'}:${error?.message ?? 'unknown'}`)
      }
    })

    let resolveDone: ((status: string | undefined) => void) | null = null
    const done = waitFor<string | undefined>((resolve) => { resolveDone = resolve }, 30_000)
    const orchestrator = new ShadowOrchestrator(client, {
      onGhostReplyDelta: (delta) => {
        cumulativeText = delta.text
        firstDeltaAt ??= Date.now()
      },
      onMetric: (metric) => resolveDone?.(metric.status),
    })

    orchestrator.start()
    try {
      await client.connect({
        apiKey,
        instructions: 'Tu aides en français. N’émets jamais de sortie audio.',
      })

      const speech = generatedSpeechFixture(directory)
      const chunkBytes = 480 * 2
      speechSentAt = Date.now()
      for (let offset = 0; offset < speech.byteLength; offset += chunkBytes) {
        expect(client.appendAudio(speech.subarray(offset, offset + chunkBytes))).toBe(true)
      }

      const trailingSilence = Buffer.alloc(24_000 * 2)
      for (let offset = 0; offset < trailingSilence.byteLength; offset += chunkBytes) {
        expect(client.appendAudio(trailingSilence.subarray(offset, offset + chunkBytes))).toBe(true)
      }

      const status = await done
      expect(status).toBe('completed')
      expect(protocolErrors).toEqual([])
      expect(cumulativeText.trim().length).toBeGreaterThan(0)
      expect(firstDeltaAt).not.toBeNull()
      expect((firstDeltaAt ?? Infinity) - speechSentAt).toBeLessThan(15_000)
      expect(eventTypes).toContain('input_audio_buffer.committed')
      expect(eventTypes).toContain('response.output_text.delta')
      expect(eventTypes.some((type) => type.includes('output_audio'))).toBe(false)
      const diagnostics = client.getDiagnostics()
      expect(diagnostics).toMatchObject({
        audioChunksDropped: 0,
        protocolErrors: 0,
        state: 'connected',
      })
      // Sanitized proof only: never print the key, generated speech, model
      // response, request IDs, or protocol error payloads.
      process.stderr.write(`${[
        '[realtime-live-proof]',
        'model=gpt-realtime-2.1',
        `status=${status}`,
        `firstTextDeltaMs=${(firstDeltaAt ?? speechSentAt) - speechSentAt}`,
        `textChars=${cumulativeText.trim().length}`,
        `audioOutputEvents=${eventTypes.filter((type) => type.includes('output_audio')).length}`,
        `audioChunksDropped=${diagnostics.audioChunksDropped}`,
        `protocolErrors=${diagnostics.protocolErrors}`,
      ].join(' ')}\n`)
    } finally {
      orchestrator.stop()
      unsubscribeEvents()
      client.disconnect()
    }
  }, 45_000)
})
