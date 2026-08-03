import { execFileSync } from 'child_process'
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { OpenAIRealtimeClient, type RealtimeServerEvent } from '../realtime/openAIRealtimeClient'
import { ShadowOrchestrator } from '../realtime/shadowOrchestrator'
import type { CoachFrame } from '../realtime/coachTypes'
import { compileStableMeetingInstructions } from '../meeting/briefService'
import { createDefaultShadowProfile } from '../meeting/shadowProfileService'
import { createDefaultMeetingBrief } from '../meeting/types'

const apiKey = process.env.OPENAI_API_KEY?.trim() ?? ''
const canRun = process.env.OPENAI_LIVE_TEST === '1' && Boolean(apiKey) && process.platform === 'darwin'

const wait = (milliseconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, milliseconds))

function speechFixture(directory: string): Buffer {
  const aiff = join(directory, 'coach.aiff')
  const wav = join(directory, 'coach.wav')
  execFileSync('/usr/bin/say', ['-v', 'Thomas', '-o', aiff, 'Nous devons décider aujourd’hui. Le budget reste incertain et personne n’a confirmé la date de livraison.'], { stdio: 'ignore' })
  execFileSync('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI16@24000', '-c', '1', aiff, wav], { stdio: 'ignore' })
  const buffer = readFileSync(wav)
  let offset = 12
  while (offset + 8 <= buffer.byteLength) {
    const length = buffer.readUInt32LE(offset + 4)
    if (buffer.toString('ascii', offset, offset + 4) === 'data') return Buffer.from(buffer.subarray(offset + 8, offset + 8 + length))
    offset += 8 + length + (length % 2)
  }
  throw new Error('Generated fixture has no WAV data chunk')
}

describe.skipIf(!canRun)('OpenAI Realtime coach live opt-in proof', () => {
  let directory: string
  beforeAll(() => { directory = mkdtempSync(join(tmpdir(), 'raven-coach-live-')) })
  afterAll(() => { rmSync(directory, { recursive: true, force: true }) })

  it('streams ghost first and publishes a correlated coach frame through an OOB function call', async () => {
    const client = new OpenAIRealtimeClient({ connectTimeoutMs: 15_000 })
    const protocolErrors: string[] = []
    const responseModes: Array<{ lane: string; conversation: unknown }> = []
    const eventCounts = new Map<string, number>()
    let firstGhostAt = 0
    let coachAt = 0
    let ghostChars = 0
    let frame: CoachFrame | null = null
    const brief = {
      ...createDefaultMeetingBrief(),
      narrative: 'Tu aides Arnaud, Product Manager, à clarifier une décision dont le budget et la date restent incertains.',
      participants: [{ id: 'arnaud', name: 'Arnaud', role: 'Product Manager', interests: ['Clarifier la décision'] }],
    }
    const profile = createDefaultShadowProfile()
    const compiled = compileStableMeetingInstructions(brief, profile)
    client.onEvent((event: RealtimeServerEvent) => {
      eventCounts.set(event.type, (eventCounts.get(event.type) ?? 0) + 1)
      if (event.type === 'error') protocolErrors.push(JSON.stringify(event.error ?? {}))
      if (event.type === 'response.created') {
        const response = event.response as { conversation?: unknown; metadata?: { lane?: string } } | undefined
        responseModes.push({ lane: response?.metadata?.lane ?? '', conversation: response?.conversation })
      }
    })

    let resolveProof!: () => void
    const proof = new Promise<void>((resolve, reject) => {
      resolveProof = resolve
      setTimeout(() => reject(new Error(`Coach live proof timed out; ghostChars=${ghostChars}; frame=${Boolean(frame)}; lanes=${responseModes.map((item) => item.lane).join(',') || 'none'}; events=${[...eventCounts.entries()].map(([type, count]) => `${type}:${count}`).join(',') || 'none'}; protocolErrors=${protocolErrors.length}`)), 40_000)
    })
    const orchestrator = new ShadowOrchestrator(client, {
      buildGhostInstructions: () => `${compiled}\nRéponds en une phrase prononçable maintenant à la première personne, sans commentaire méta.`,
      buildCoachInstructions: (turnId, generation) => [
        compiled,
        'Appelle obligatoirement publish_coach_frame, sans texte libre.',
        `Recopie exactement turnId=${turnId} et generation=${generation}.`,
        'Utilise sourceHint=system, une date ISO valide et au plus 7 cartes parmi les politiques actives, avec une expiration future. Ne produis jamais STEER, désactivé dans ce profil.',
      ].join('\n'),
      onGhostReplyDelta: (delta) => {
        firstGhostAt ||= Date.now()
        ghostChars = delta.text.length
        if (frame) resolveProof()
      },
      onCoachFrame: (value) => {
        coachAt = Date.now()
        frame = value
        if (firstGhostAt) resolveProof()
      },
    })
    orchestrator.start()
    try {
      await client.connect({ apiKey, instructions: 'Copilote privé francophone. Sorties texte uniquement.' })
      const speech = speechFixture(directory)
      const chunkBytes = 960
      for (let offset = 0; offset < speech.byteLength; offset += chunkBytes) {
        client.appendAudio(speech.subarray(offset, offset + chunkBytes))
        await wait(20)
      }
      const silence = Buffer.alloc(48_000)
      for (let offset = 0; offset < silence.byteLength; offset += chunkBytes) {
        client.appendAudio(silence.subarray(offset, offset + chunkBytes))
        await wait(20)
      }
      client.commitAudio()
      await proof
      expect(protocolErrors).toEqual([])
      expect(ghostChars).toBeGreaterThan(0)
      expect(frame).not.toBeNull()
      expect(frame!.cards.length).toBeGreaterThan(0)
      expect(frame!.cards.length).toBeLessThanOrEqual(7)
      expect(frame!.cards.every((card) => card.type !== 'STEER')).toBe(true)
      expect(firstGhostAt).toBeLessThanOrEqual(coachAt)
      expect(responseModes.map((item) => item.lane)).toEqual(expect.arrayContaining(['ghost_reply', 'coach_frame']))
      expect(responseModes.every((item) => item.conversation === undefined || item.conversation === 'none')).toBe(true)
      process.stderr.write(`[realtime-coach-live-proof] model=gpt-realtime-2.1 ghostBeforeCoach=${firstGhostAt <= coachAt} ghostChars=${ghostChars} cards=${frame!.cards.length} protocolErrors=0\n`)
    } finally {
      orchestrator.stop()
      client.disconnect()
    }
  }, 55_000)
})
