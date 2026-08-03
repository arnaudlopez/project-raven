import { describe, expect, it, vi } from 'vitest'
import { BriefComposer } from '../meeting/briefComposer'
import { createDefaultShadowProfile } from '../meeting/shadowProfileService'
import { createDefaultMeetingBrief } from '../meeting/types'

describe('BriefComposer', () => {
  it('returns sourced, non-silent local proposals and preserves the explicit brief', async () => {
    const provider = {
      search: vi.fn().mockResolvedValue([{ id: 'c1', content: 'La mission doit clarifier les critères de succès.', score: 0.8, provenance: { provider: 'local', modeId: 'mode-1', fileName: 'mission.md' } }]),
    }
    const brief = { ...createDefaultMeetingBrief(), narrative: 'Arnaud échange avec Samuel.', context: { modeId: 'mode-1', vocabulary: [], notes: '' } }
    const profile = createDefaultShadowProfile()
    const result = await new BriefComposer(provider, () => new Date('2026-08-03T14:00:00.000Z')).compose(brief, profile)
    expect(result.brief.narrative).toBe(brief.narrative)
    expect(result.brief.context.notes).toContain('[mission.md]')
    expect(result.proposals[0]).toMatchObject({ sources: [{ provider: 'local', fileName: 'mission.md' }], generatedAt: '2026-08-03T14:00:00.000Z' })
  })

  it('falls back to the unchanged generalist configuration when no knowledge matches', async () => {
    const provider = { search: vi.fn().mockResolvedValue([]) }
    const brief = createDefaultMeetingBrief()
    const profile = createDefaultShadowProfile()
    await expect(new BriefComposer(provider).compose(brief, profile)).resolves.toEqual({ brief, profile, proposals: [] })
  })
})
