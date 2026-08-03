import { createHash } from 'crypto'
import type { KnowledgeChunk, KnowledgeProvider, KnowledgeSearchRequest } from './types'

type RetrievedChunk = { chunkText: string; fileName: string; score: number }
type Retriever = (modeId: string, query: string, topK?: number) => Promise<RetrievedChunk[]>

export interface LocalRagProviderOptions {
  getModeId: () => string | null
  retrieve?: Retriever
}

export class LocalRagProvider implements KnowledgeProvider {
  constructor(private readonly options: LocalRagProviderOptions) {}

  async search(request: KnowledgeSearchRequest): Promise<KnowledgeChunk[]> {
    const modeId = request.filters?.modeId ?? this.options.getModeId()
    if (!modeId || !request.query.trim()) return []
    const retrieve = this.options.retrieve ?? (await import('../services/ragService')).retrieveRelevantChunks
    const rows = await retrieve(modeId, request.query.trim(), Math.min(12, Math.max(1, request.limit ?? 5)))
    const fileNames = request.filters?.fileNames
    return rows
      .filter((row) => !fileNames || fileNames.includes(row.fileName))
      .map((row, index) => ({
        id: createHash('sha256').update(`${modeId}\0${row.fileName}\0${index}\0${row.chunkText}`).digest('hex').slice(0, 24),
        content: row.chunkText,
        score: row.score,
        provenance: { provider: 'local' as const, modeId, fileName: row.fileName },
      }))
  }
}
