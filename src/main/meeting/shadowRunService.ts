import { randomUUID } from 'crypto'
import type { CoachFrame, CoachCard } from '../realtime/coachTypes'
import {
  databaseService,
  type CoachCardEventRecord,
  type CoachCardEventType,
  type ShadowConfigSource,
  type ShadowConfigRevisionRecord,
  type ShadowRunRecord,
} from '../services/database'
import type { MeetingBrief, ShadowProfile } from './types'

export interface ShadowRunSnapshot {
  run: ShadowRunRecord | null
  activeRevision: number
  brief: MeetingBrief | null
  profile: ShadowProfile | null
}

export interface ShadowRunServiceOptions {
  startShadow: () => Promise<void>
  stopShadow: () => Promise<void>
  updateRealtimeInstructions: (brief: MeetingBrief, profile: ShadowProfile) => Promise<void>
  getNextGeneration: () => number
  now?: () => number
  onStateChanged?: (snapshot: ShadowRunSnapshot) => void
  onHistoryDegraded?: (message: string) => void
}

export class ShadowRunService {
  private readonly now: () => number
  private currentRun: ShadowRunRecord | null = null
  private brief: MeetingBrief | null = null
  private profile: ShadowProfile | null = null
  private activeRevision = 0
  private cards = new Map<string, CoachCard>()

  constructor(private readonly options: ShadowRunServiceOptions) {
    this.now = options.now ?? Date.now
  }

  initialize(): number {
    return databaseService.recoverInterruptedShadowRuns(this.now())
  }

  getSnapshot(): ShadowRunSnapshot {
    return structuredClone({
      run: this.currentRun,
      activeRevision: this.activeRevision,
      brief: this.brief,
      profile: this.profile,
    })
  }

  async start(args: {
    meetingSessionId: string
    recordingEnabledAtStart: boolean
    retainCoachHistory: boolean
    brief: MeetingBrief
    profile: ShadowProfile
    source?: ShadowConfigSource
  }): Promise<ShadowRunSnapshot> {
    if (this.currentRun && ['STARTING', 'RUNNING', 'ENDING'].includes(this.currentRun.status)) {
      throw new Error('Une session Shadow est déjà active.')
    }
    const startedAt = this.now()
    const run: ShadowRunRecord = {
      id: randomUUID(),
      meetingSessionId: args.meetingSessionId,
      status: 'STARTING',
      recordingEnabledAtStart: args.recordingEnabledAtStart,
      retainCoachHistory: args.retainCoachHistory,
      startedAt,
      endedAt: null,
      interruptedAt: null,
    }
    databaseService.saveShadowProfile(args.profile)
    databaseService.createShadowRun(run)
    const revision: ShadowConfigRevisionRecord = {
      id: randomUUID(),
      runId: run.id,
      revision: 1,
      source: args.source ?? 'MANUAL',
      briefSnapshot: args.brief,
      profileSnapshot: args.profile,
      status: 'ACTIVE',
      createdAt: startedAt,
      effectiveFromGeneration: 1,
    }
    databaseService.addShadowConfigRevision(revision)
    this.currentRun = run
    this.brief = structuredClone(args.brief)
    this.profile = structuredClone(args.profile)
    this.activeRevision = 1
    this.cards.clear()
    this.emit()
    try {
      await this.options.startShadow()
      const running = { ...run, status: 'RUNNING' as const }
      databaseService.updateShadowRun(run.id, { status: 'RUNNING' })
      this.currentRun = running
      this.emit()
      return this.getSnapshot()
    } catch (error) {
      const endedAt = this.now()
      databaseService.updateShadowRun(run.id, { status: 'ERROR', endedAt })
      this.currentRun = { ...run, status: 'ERROR', endedAt }
      this.emit()
      throw error
    }
  }

  async updateConfiguration(args: {
    brief: MeetingBrief
    profile: ShadowProfile
    source?: ShadowConfigSource
  }): Promise<ShadowRunSnapshot> {
    const run = this.requireRunning()
    const revisionNumber = this.activeRevision + 1
    const revision: ShadowConfigRevisionRecord = {
      id: randomUUID(),
      runId: run.id,
      revision: revisionNumber,
      source: args.source ?? 'LIVE_UPDATE',
      briefSnapshot: args.brief,
      profileSnapshot: args.profile,
      status: 'CANDIDATE',
      createdAt: this.now(),
      effectiveFromGeneration: null,
    }
    databaseService.addShadowConfigRevision(revision)
    try {
      await this.options.updateRealtimeInstructions(args.brief, args.profile)
      const effective = this.options.getNextGeneration()
      databaseService.setShadowConfigRevisionStatus(run.id, revisionNumber, 'ACTIVE', effective)
      this.activeRevision = revisionNumber
      this.brief = structuredClone(args.brief)
      this.profile = structuredClone(args.profile)
      this.emit()
      return this.getSnapshot()
    } catch (error) {
      databaseService.setShadowConfigRevisionStatus(run.id, revisionNumber, 'REJECTED', null)
      throw error
    }
  }

  async end(): Promise<ShadowRunSnapshot> {
    const run = this.currentRun
    if (!run || !['STARTING', 'RUNNING'].includes(run.status)) return this.getSnapshot()
    databaseService.updateShadowRun(run.id, { status: 'ENDING' })
    this.currentRun = { ...run, status: 'ENDING' }
    this.emit()
    try {
      await this.options.stopShadow()
    } finally {
      const endedAt = this.now()
      databaseService.updateShadowRun(run.id, { status: 'ENDED', endedAt })
      this.currentRun = { ...run, status: 'ENDED', endedAt }
      this.emit()
    }
    return this.getSnapshot()
  }

  interrupt(): ShadowRunSnapshot {
    const run = this.currentRun
    if (!run || !['STARTING', 'RUNNING', 'ENDING'].includes(run.status)) return this.getSnapshot()
    const interruptedAt = this.now()
    databaseService.updateShadowRun(run.id, { status: 'INTERRUPTED', interruptedAt, endedAt: interruptedAt })
    this.currentRun = { ...run, status: 'INTERRUPTED', interruptedAt, endedAt: interruptedAt }
    this.emit()
    return this.getSnapshot()
  }

  applyCoachFrame(frame: CoachFrame): void {
    const run = this.currentRun
    if (!run || run.status !== 'RUNNING') return
    const next = new Map(frame.cards.filter((card) => card.status === 'active').map((card) => [card.id, card]))
    if (run.retainCoachHistory) {
      for (const card of frame.cards) {
        const previous = this.cards.get(card.id)
        const eventType: CoachCardEventType = card.status === 'resolved'
          ? 'RESOLVED'
          : card.status === 'removed'
            ? 'REMOVED'
            : previous ? 'UPDATED' : 'CREATED'
        this.persistCardEvent(frame, card, eventType)
      }
      for (const [id, card] of this.cards) {
        if (!next.has(id) && !frame.cards.some((candidate) => candidate.id === id)) {
          this.persistCardEvent(frame, card, 'REMOVED')
        }
      }
    }
    this.cards = next
  }

  recordUserAction(card: CoachCard, eventType: Extract<CoachCardEventType, 'PINNED' | 'UNPINNED' | 'IGNORED'>): void {
    const run = this.currentRun
    if (!run || !run.retainCoachHistory) return
    const now = this.now()
    try {
      databaseService.addCoachCardEvent({
        id: `${run.id}:action:${now}:${card.id}:${eventType}`,
        runId: run.id,
        configRevision: this.activeRevision,
        turnId: 'user-action',
        generation: this.options.getNextGeneration() - 1,
        cardId: card.id,
        cardType: card.type,
        eventType,
        text: card.body,
        rationale: card.rationale,
        evidence: [],
        priority: card.priority,
        confidence: card.confidence,
        generatedAt: now,
        displayedAt: null,
        userActionAt: now,
      })
    } catch (error) {
      this.historyDegraded(error)
    }
  }

  private persistCardEvent(frame: CoachFrame, card: CoachCard, eventType: CoachCardEventType): void {
    const run = this.currentRun
    if (!run) return
    const generatedAt = Date.parse(frame.createdAt)
    const event: CoachCardEventRecord = {
      id: `${run.id}:${frame.generation}:${card.id}:${eventType}`,
      runId: run.id,
      configRevision: this.activeRevision,
      turnId: frame.turnId,
      generation: frame.generation,
      cardId: card.id,
      cardType: card.type,
      eventType,
      text: card.body,
      rationale: card.rationale,
      evidence: [],
      priority: card.priority,
      confidence: card.confidence,
      generatedAt: Number.isFinite(generatedAt) ? generatedAt : this.now(),
      displayedAt: this.now(),
      userActionAt: null,
    }
    try {
      databaseService.addCoachCardEvent(event)
    } catch (error) {
      this.historyDegraded(error)
    }
  }

  private requireRunning(): ShadowRunRecord {
    if (!this.currentRun || this.currentRun.status !== 'RUNNING') {
      throw new Error('Aucune session Shadow active.')
    }
    return this.currentRun
  }

  private historyDegraded(error: unknown): void {
    this.options.onHistoryDegraded?.(error instanceof Error ? error.message : String(error))
  }

  private emit(): void {
    this.options.onStateChanged?.(this.getSnapshot())
  }
}
