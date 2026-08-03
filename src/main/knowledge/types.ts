export interface KnowledgeSearchRequest {
  query: string
  limit?: number
  filters?: { modeId?: string | null; fileNames?: string[] }
}

export interface KnowledgeChunk {
  id: string
  content: string
  score: number
  provenance: {
    provider: 'local'
    modeId: string
    fileName: string
  }
}

export interface KnowledgeProvider {
  search(request: KnowledgeSearchRequest): Promise<KnowledgeChunk[]>
}
