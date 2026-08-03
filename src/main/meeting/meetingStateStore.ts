import type { MeetingBrief } from './types'
import type { CoachFrame } from '../realtime/coachTypes'

export interface MeetingStateSnapshot {
  version: number
  topic: string
  sourceHint: 'mic' | 'system' | 'overlap' | 'unknown'
  agenda: Array<{ id: string; title: string; status: string }>
  decisions: string[]
  openQuestions: string[]
  updatedAt: string
}

export class MeetingStateStore {
  private snapshot: MeetingStateSnapshot

  constructor(brief: MeetingBrief, now = new Date().toISOString()) {
    this.snapshot = initialSnapshot(brief, now)
  }

  reset(brief: MeetingBrief, now = new Date().toISOString()): MeetingStateSnapshot {
    this.snapshot = initialSnapshot(brief, now)
    return this.getSnapshot()
  }

  updateBrief(brief: MeetingBrief, now = new Date().toISOString()): MeetingStateSnapshot {
    const previousAgenda = new Map(this.snapshot.agenda.map((item) => [item.id, item.status]))
    this.snapshot = {
      ...this.snapshot,
      version: this.snapshot.version + 1,
      agenda: brief.agenda.map(({ id, title, status }) => ({ id, title, status: previousAgenda.get(id) ?? status })),
      openQuestions: unique([...brief.questions.required, ...this.snapshot.openQuestions]).slice(0, 12),
      updatedAt: now,
    }
    return this.getSnapshot()
  }

  setSourceHint(sourceHint: MeetingStateSnapshot['sourceHint'], now = new Date().toISOString()): void {
    this.snapshot = { ...this.snapshot, version: this.snapshot.version + 1, sourceHint, updatedAt: now }
  }

  applyCoachFrame(frame: CoachFrame): MeetingStateSnapshot {
    const questions = frame.cards.filter((card) => card.type === 'ASK').map((card) => card.body)
    const watch = frame.cards.filter((card) => card.type === 'WATCH').map((card) => card.body)
    this.snapshot = {
      ...this.snapshot,
      version: this.snapshot.version + 1,
      topic: frame.topic || this.snapshot.topic,
      openQuestions: unique([...questions, ...this.snapshot.openQuestions]).slice(0, 12),
      decisions: unique([...watch.filter((item) => /décision|accord|engagement/i.test(item)), ...this.snapshot.decisions]).slice(0, 12),
      updatedAt: frame.createdAt,
    }
    return this.getSnapshot()
  }

  getSnapshot(): MeetingStateSnapshot {
    return structuredClone(this.snapshot)
  }
}

function initialSnapshot(brief: MeetingBrief, now: string): MeetingStateSnapshot {
  return {
    version: 1,
    topic: brief.objective,
    sourceHint: 'unknown',
    agenda: brief.agenda.map(({ id, title, status }) => ({ id, title, status })),
    decisions: [],
    openQuestions: [...brief.questions.required],
    updatedAt: now,
  }
}

function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))]
}
