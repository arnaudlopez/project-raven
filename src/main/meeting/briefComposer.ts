import type { KnowledgeProvider } from '../knowledge/types'
import type { MeetingBrief, ShadowProfile } from './types'

export interface BriefProposal {
  field: 'context.notes' | 'profile.watchFor'
  value: string | string[]
  sources: Array<{ provider: string; fileName: string }>
  confidence: number
  generatedAt: string
}

export interface ComposedShadowDraft {
  brief: MeetingBrief
  profile: ShadowProfile
  proposals: BriefProposal[]
}

export class BriefComposer {
  constructor(private readonly provider: KnowledgeProvider, private readonly now = () => new Date()) {}

  async compose(brief: MeetingBrief, profile: ShadowProfile): Promise<ComposedShadowDraft> {
    const query = [brief.narrative, brief.objective, brief.participants.map((participant) => `${participant.name} ${participant.role}`).join(' ')]
      .filter(Boolean)
      .join('\n')
      .slice(0, 4_000)
    const chunks = await this.provider.search({ query, limit: 5, filters: { modeId: brief.context.modeId } })
    if (chunks.length === 0) return { brief, profile, proposals: [] }
    const sources = chunks.map((chunk) => ({ provider: chunk.provenance.provider, fileName: chunk.provenance.fileName }))
    const notes = chunks
      .map((chunk) => `[${chunk.provenance.fileName}] ${compact(chunk.content, 500)}`)
      .join('\n')
      .slice(0, 3_000)
    const watchFor = [...new Set([...profile.watchFor, ...sources.map((source) => `Contexte à vérifier : ${source.fileName}`)])].slice(0, 20)
    const generatedAt = this.now().toISOString()
    const confidence = Math.max(0, Math.min(1, chunks.reduce((sum, chunk) => sum + chunk.score, 0) / chunks.length))
    return {
      brief: {
        ...brief,
        context: {
          ...brief.context,
          notes: [brief.context.notes, 'Proposition issue des connaissances locales — à valider :', notes].filter(Boolean).join('\n\n').slice(0, 5_000),
        },
      },
      profile: { ...profile, watchFor },
      proposals: [
        { field: 'context.notes', value: notes, sources, confidence, generatedAt },
        { field: 'profile.watchFor', value: watchFor, sources, confidence, generatedAt },
      ],
    }
  }
}

function compact(value: string, max: number): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, max)
}
