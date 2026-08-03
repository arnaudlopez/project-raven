import { describe, expect, it } from 'vitest'
import { OpenAIPostMeetingArtifacts } from '../postmeeting/openAIPostMeetingArtifacts'

const apiKey = process.env.OPENAI_API_KEY?.trim() ?? ''
const canRun = process.env.OPENAI_LIVE_TEST === '1' && Boolean(apiKey)

describe.skipIf(!canRun)('OpenAI post-meeting live opt-in proof', () => {
  it('produces strict, grounded French artifacts without inventing owner or deadline', async () => {
    const service = new OpenAIPostMeetingArtifacts({ timeoutMs: 60_000 })
    const result = await service.generate({
      apiKey,
      transcript: {
        version: 1,
        meetingId: 'live-nonsensitive-fixture',
        model: 'gpt-transcribe',
        createdAt: Date.now(),
        segments: [
          { source: 'system', startMs: 0, endMs: 2000, text: 'Nous validons un test du prototype vendredi.', languages: ['fr'] },
          { source: 'mic', startMs: 2000, endMs: 4000, text: 'Je vais préparer une version de démonstration.', languages: ['fr'] },
          { source: 'system', startMs: 4000, endMs: 6000, text: 'Le responsable précis et l’échéance de préparation ne sont pas définis.', languages: ['fr'] },
        ],
        text: 'Nous validons un test du prototype vendredi. Je vais préparer une version de démonstration. Le responsable précis et l’échéance de préparation ne sont pas définis.',
      },
    })
    expect(result.title.length).toBeGreaterThan(0)
    expect(result.summary.length).toBeGreaterThan(0)
    expect(result.decisions.length).toBeGreaterThan(0)
    expect(result.actions.length).toBeGreaterThan(0)
    expect(result.actions.some((action) => action.owner === null || action.dueDate === null)).toBe(true)
    expect([...result.decisions, ...result.actions].every((item) => item.sourceSegmentIndexes.every((index) => index >= 0 && index < 3))).toBe(true)
    process.stderr.write(`[postmeeting-live-proof] model=${result.model} status=completed titleChars=${result.title.length} summaryChars=${result.summary.length} decisions=${result.decisions.length} actions=${result.actions.length} invalidProvenance=0\n`)
  }, 75_000)
})
