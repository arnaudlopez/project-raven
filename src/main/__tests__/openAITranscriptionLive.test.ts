import { execFileSync } from 'child_process'
import { mkdtempSync, rmSync, statSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { OpenAIFileTranscription } from '../postmeeting/openAIFileTranscription'

const liveEnabled = process.env.OPENAI_LIVE_TEST === '1'
const apiKey = process.env.OPENAI_API_KEY?.trim() ?? ''
const canRun = liveEnabled && Boolean(apiKey) && process.platform === 'darwin'

describe.skipIf(!canRun)('OpenAI gpt-transcribe live opt-in proof', () => {
  let directory: string
  let wavPath: string

  beforeAll(() => {
    directory = mkdtempSync(join(tmpdir(), 'raven-transcription-live-'))
    const aiffPath = join(directory, 'fixture.aiff')
    wavPath = join(directory, 'fixture.wav')
    execFileSync('/usr/bin/say', [
      '-v', 'Thomas',
      '-o', aiffPath,
      'Bonjour. Ceci est une vérification non sensible de la transcription différée de Raven.',
    ], { stdio: 'ignore' })
    execFileSync('/usr/bin/afconvert', [
      '-f', 'WAVE',
      '-d', 'LEI16@16000',
      '-c', '1',
      aiffPath,
      wavPath,
    ], { stdio: 'ignore' })
  })

  afterAll(() => {
    rmSync(directory, { recursive: true, force: true })
  })

  it('transcribes a finalized WAV with gpt-transcribe and emits only sanitized proof', async () => {
    const bytes = statSync(wavPath).size
    const transcriber = new OpenAIFileTranscription({ timeoutMs: 30_000 })
    const result = await transcriber.transcribe({
      apiKey,
      chunk: { source: 'mic', index: 0, startMs: 0, endMs: 5000, path: wavPath },
      languages: ['fr'],
      keywords: ['Raven'],
    })
    expect(result.text.length).toBeGreaterThan(0)
    process.stderr.write(`${[
      '[transcription-live-proof]',
      'model=gpt-transcribe',
      'status=completed',
      `textChars=${result.text.length}`,
      `languages=${result.languages.length}`,
      `audioBytes=${bytes}`,
    ].join(' ')}\n`)
  }, 45_000)
})
