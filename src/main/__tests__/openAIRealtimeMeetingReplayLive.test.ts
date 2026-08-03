import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  OPENAI_REALTIME_MODEL,
  OpenAIRealtimeClient,
  type RealtimeServerEvent,
} from '../realtime/openAIRealtimeClient'
import { ShadowOrchestrator, type ShadowResponseMetric } from '../realtime/shadowOrchestrator'
import type { CoachFrame, CoachCard } from '../realtime/coachTypes'

const apiKey = process.env.OPENAI_API_KEY?.trim() ?? ''
const audioPath = process.env.RAVEN_REPLAY_AUDIO_PATH?.trim() ?? ''
const startSeconds = Number(process.env.RAVEN_REPLAY_START_SECONDS ?? '0')
const durationSeconds = Number(process.env.RAVEN_REPLAY_DURATION_SECONDS ?? '180')
const canRun = process.env.OPENAI_LIVE_TEST === '1'
  && Boolean(apiKey)
  && Boolean(audioPath)
  && existsSync(audioPath)
  && process.platform === 'darwin'

const wait = (milliseconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, milliseconds))

function extractPcm24Khz(): Buffer {
  return execFileSync('ffmpeg', [
    '-v', 'error',
    '-ss', String(startSeconds),
    '-t', String(durationSeconds),
    '-i', audioPath,
    '-vn',
    '-f', 's16le',
    '-acodec', 'pcm_s16le',
    '-ar', '24000',
    '-ac', '1',
    'pipe:1',
  ], { maxBuffer: 32 * 1024 * 1024 })
}

describe.skipIf(!canRun)('OpenAI Realtime Shadow meeting replay', () => {
  it('coaches Arnaud from a three-minute real meeting excerpt', async () => {
    const client = new OpenAIRealtimeClient({ connectTimeoutMs: 15_000 })
    const protocolErrors: string[] = []
    const frames: CoachFrame[] = []
    const metrics: ShadowResponseMetric[] = []
    const ghostReplies = new Map<number, string>()

    client.onEvent((event: RealtimeServerEvent) => {
      if (event.type === 'error') protocolErrors.push(JSON.stringify(event.error ?? {}))
    })

    const brief = [
      'Tu es le copilote privé d’Arnaud, Product Manager.',
      'Il échange avec Samuel, directeur d’une SSII, au sujet d’une mission produit et de la capacité d’Arnaud à travailler avec l’équipe.',
      'Aide Arnaud à clarifier le besoin, identifier les critères de succès, poser les bonnes questions et formuler des réponses immédiatement prononçables.',
      'Ne confonds jamais les deux interlocuteurs et n’invente aucun fait non entendu.',
    ].join(' ')

    const orchestrator = new ShadowOrchestrator(client, {
      buildGhostInstructions: () => `${brief} Réponds à la place d’Arnaud en une phrase courte, à la première personne, sans commentaire méta.`,
      buildCoachInstructions: (turnId, generation) => [
        brief,
        'Appelle obligatoirement publish_coach_frame, sans texte libre.',
        `Recopie exactement turnId=${turnId} et generation=${generation}.`,
        'La frame est le snapshot complet du tableau actuel. Inclus toute carte encore utile, omets ce qui est obsolète et réutilise exactement le même identifiant pour une même recommandation.',
        'Produis au plus cinq cartes réellement utiles parmi SAY_NOW, ASK et WATCH. Utilise sourceHint=unknown et des dates ISO valides.',
      ].join('\n'),
      onGhostReplyDelta: (delta) => {
        ghostReplies.set(delta.generation, delta.text)
      },
      onCoachFrame: (frame) => frames.push(frame),
      onMetric: (metric) => metrics.push(metric),
    })

    orchestrator.start()
    try {
      await client.connect({ apiKey, instructions: `${brief} Sorties texte uniquement.` })
      const pcm = extractPcm24Khz()
      const chunkBytes = 960 // 20 ms of mono signed 16-bit PCM at 24 kHz

      for (let offset = 0; offset < pcm.byteLength; offset += chunkBytes) {
        expect(client.appendAudio(pcm.subarray(offset, offset + chunkBytes))).toBe(true)
        await wait(20)
      }

      const trailingSilence = Buffer.alloc(48_000 * 2)
      for (let offset = 0; offset < trailingSilence.byteLength; offset += chunkBytes) {
        expect(client.appendAudio(trailingSilence.subarray(offset, offset + chunkBytes))).toBe(true)
        await wait(20)
      }
      client.commitAudio()
      await wait(12_000)

      const cards = frames.flatMap((frame) => frame.cards)
      expect(protocolErrors).toEqual([])
      expect(ghostReplies.size).toBeGreaterThan(0)
      expect(frames.length).toBeGreaterThan(0)
      expect(cards.length).toBeGreaterThan(0)

      const outputDirectory = mkdtempSync(join(tmpdir(), 'raven-shadow-replay-result-'))
      const outputPath = join(outputDirectory, 'result.json')
      writeFileSync(outputPath, JSON.stringify({
        model: OPENAI_REALTIME_MODEL,
        source: { audioPath, startSeconds, durationSeconds },
        brief,
        protocolErrors,
        diagnostics: client.getDiagnostics(),
        ghostReplies: [...ghostReplies.entries()].map(([generation, text]) => ({ generation, text })),
        frames,
        metrics,
        summary: summarizeCards(cards),
      }, null, 2))

      process.stderr.write(`[shadow-meeting-replay] model=${OPENAI_REALTIME_MODEL} duration=${durationSeconds}s ghostReplies=${ghostReplies.size} frames=${frames.length} cards=${cards.length} protocolErrors=${protocolErrors.length} output=${outputPath}\n`)
    } finally {
      orchestrator.stop()
      client.disconnect()
    }
  }, 240_000)
})

function summarizeCards(cards: CoachCard[]): Record<string, number> {
  return cards.reduce<Record<string, number>>((counts, card) => {
    counts[card.type] = (counts[card.type] ?? 0) + 1
    return counts
  }, {})
}
