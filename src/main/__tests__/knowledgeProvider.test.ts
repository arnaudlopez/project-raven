import { describe, expect, it, vi } from 'vitest'
import { LocalRagProvider } from '../knowledge/localRagProvider'

describe('LocalRagProvider', () => {
  it('wraps the existing local RAG with provenance and optional filtering', async () => {
    const retrieve = vi.fn().mockResolvedValue([
      { chunkText: 'Alpha', fileName: 'brief.md', score: 0.9 },
      { chunkText: 'Beta', fileName: 'notes.md', score: 0.8 },
    ])
    const provider = new LocalRagProvider({ getModeId: () => 'mode-1', retrieve })
    const result = await provider.search({ query: 'decision', limit: 3, filters: { fileNames: ['brief.md'] } })
    expect(retrieve).toHaveBeenCalledWith('mode-1', 'decision', 3)
    expect(result).toEqual([expect.objectContaining({
      content: 'Alpha',
      provenance: { provider: 'local', modeId: 'mode-1', fileName: 'brief.md' },
    })])
  })

  it('does not initialize retrieval without an explicitly selected local context', async () => {
    const retrieve = vi.fn()
    const provider = new LocalRagProvider({ getModeId: () => null, retrieve })
    await expect(provider.search({ query: 'anything' })).resolves.toEqual([])
    expect(retrieve).not.toHaveBeenCalled()
  })
})
