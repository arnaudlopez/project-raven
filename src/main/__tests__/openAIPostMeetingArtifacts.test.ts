import { describe, expect, it, vi } from 'vitest'
import { OpenAIPostMeetingArtifacts } from '../postmeeting/openAIPostMeetingArtifacts'
import type { FinalTranscript } from '../postmeeting/types'

describe('OpenAIPostMeetingArtifacts', () => {
  it('requests strict stored-off structured output and preserves nullable unknowns', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body)) as Record<string, unknown>
      expect(request).toMatchObject({ model: 'gpt-5.6-terra', store: false })
      expect(request.text).toMatchObject({ format: { type: 'json_schema', strict: true } })
      const schema = (request.text as { format: { schema: Record<string, unknown> } }).format.schema
      expect(schema.additionalProperties).toBe(false)
      return new Response(JSON.stringify({
        status: 'completed',
        output_text: JSON.stringify({
          title: 'Pilotage produit',
          summary: 'L’équipe a validé la prochaine étape.',
          key_points: ['Le prototype est prêt.'],
          decisions: [{ text: 'Tester vendredi.', source_segment_indexes: [0, 99] }],
          actions: [{ text: 'Préparer le test.', owner: null, due_date: null, source_segment_indexes: [1] }],
        }),
      }), { status: 200 })
    })
    const service = new OpenAIPostMeetingArtifacts({ fetchImpl: fetchImpl as typeof fetch, now: () => 42 })
    const result = await service.generate({ apiKey: 'test-only', transcript: fixture() })
    expect(result).toMatchObject({
      createdAt: 42,
      model: 'gpt-5.6-terra',
      title: 'Pilotage produit',
      decisions: [{ sourceSegmentIndexes: [0] }],
      actions: [{ owner: null, dueDate: null, status: 'open', sourceSegmentIndexes: [1] }],
    })
  })

  it('fails closed on incomplete or malformed responses', async () => {
    const incomplete = new OpenAIPostMeetingArtifacts({
      fetchImpl: vi.fn(async () => new Response(JSON.stringify({ status: 'incomplete' }), { status: 200 })) as typeof fetch,
    })
    await expect(incomplete.generate({ apiKey: 'test-only', transcript: fixture() })).rejects.toThrow('not completed')

    const malformed = new OpenAIPostMeetingArtifacts({
      fetchImpl: vi.fn(async () => new Response(JSON.stringify({ status: 'completed', output_text: '{"title":1}' }), { status: 200 })) as typeof fetch,
    })
    await expect(malformed.generate({ apiKey: 'test-only', transcript: fixture() })).rejects.toThrow('title or summary')
  })
})

function fixture(): FinalTranscript {
  return {
    version: 1,
    meetingId: 'meeting-1',
    model: 'gpt-transcribe',
    createdAt: 1,
    segments: [
      { source: 'system', startMs: 0, endMs: 1000, text: 'On teste vendredi.', languages: ['fr'] },
      { source: 'mic', startMs: 1000, endMs: 2000, text: 'Je prépare le test.', languages: ['fr'] },
    ],
    text: '[00:00] Système : On teste vendredi.\n[00:01] Moi : Je prépare le test.',
  }
}
