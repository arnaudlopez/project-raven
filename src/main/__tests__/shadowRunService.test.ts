import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDefaultMeetingBrief } from '../meeting/types'
import { createDefaultShadowProfile } from '../meeting/shadowProfileService'

const db = vi.hoisted(() => ({
  saveShadowProfile: vi.fn(),
  createShadowRun: vi.fn(),
  updateShadowRun: vi.fn(),
  addShadowConfigRevision: vi.fn(),
  setShadowConfigRevisionStatus: vi.fn(),
  addCoachCardEvent: vi.fn(),
  recoverInterruptedShadowRuns: vi.fn(() => 0),
}))
vi.mock('../services/database', () => ({ databaseService: db }))

import { ShadowRunService } from '../meeting/shadowRunService'

describe('ShadowRunService', () => {
  beforeEach(() => vi.clearAllMocks())

  it('journals start, acknowledged live revision, cards and terminal end', async () => {
    const startShadow = vi.fn().mockResolvedValue(undefined)
    const stopShadow = vi.fn().mockResolvedValue(undefined)
    const updateRealtimeInstructions = vi.fn().mockResolvedValue(undefined)
    let now = 1_000
    const service = new ShadowRunService({ startShadow, stopShadow, updateRealtimeInstructions, getNextGeneration: () => 4, now: () => now++ })
    const brief = createDefaultMeetingBrief('2026-08-03T13:00:00.000Z')
    const profile = createDefaultShadowProfile('2026-08-03T13:00:00.000Z')

    await service.start({ meetingSessionId: 'session-1', recordingEnabledAtStart: false, retainCoachHistory: true, brief, profile })
    expect(startShadow).toHaveBeenCalledOnce()
    expect(db.createShadowRun).toHaveBeenCalledWith(expect.objectContaining({ status: 'STARTING', meetingSessionId: 'session-1' }))
    expect(db.updateShadowRun).toHaveBeenCalledWith(expect.any(String), { status: 'RUNNING' })

    await service.updateConfiguration({ brief: { ...brief, narrative: 'Nouveau brief' }, profile })
    expect(updateRealtimeInstructions).toHaveBeenCalledOnce()
    expect(db.setShadowConfigRevisionStatus).toHaveBeenCalledWith(expect.any(String), 2, 'ACTIVE', 4)

    service.applyCoachFrame({
      generation: 4,
      turnId: 'turn-1',
      topic: 'Mission',
      createdAt: '2026-08-03T13:00:03.000Z',
      cards: [{ id: 'card-1', type: 'ASK', title: 'Critère', body: 'Quel résultat attendez-vous ?', rationale: 'Le succès reste ambigu.', priority: 80, confidence: 0.9, status: 'active', expiresAt: '2026-08-03T13:02:00.000Z' }],
    })
    expect(db.addCoachCardEvent).toHaveBeenCalledWith(expect.objectContaining({ cardId: 'card-1', eventType: 'CREATED', configRevision: 2 }))

    await service.end()
    expect(stopShadow).toHaveBeenCalledOnce()
    expect(db.updateShadowRun).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ status: 'ENDED' }))
  })

  it('keeps the prior active revision when OpenAI rejects an update', async () => {
    const service = new ShadowRunService({
      startShadow: vi.fn().mockResolvedValue(undefined),
      stopShadow: vi.fn().mockResolvedValue(undefined),
      updateRealtimeInstructions: vi.fn().mockRejectedValue(new Error('rejected')),
      getNextGeneration: () => 2,
    })
    const brief = createDefaultMeetingBrief()
    const profile = createDefaultShadowProfile()
    await service.start({ meetingSessionId: 'session-2', recordingEnabledAtStart: false, retainCoachHistory: true, brief, profile })
    await expect(service.updateConfiguration({ brief: { ...brief, objective: 'Changed' }, profile })).rejects.toThrow('rejected')
    expect(service.getSnapshot()).toMatchObject({ activeRevision: 1, brief: { objective: brief.objective } })
    expect(db.setShadowConfigRevisionStatus).toHaveBeenCalledWith(expect.any(String), 2, 'REJECTED', null)
  })

  it('marks an active run interrupted after an unexpected capture exit', async () => {
    const service = new ShadowRunService({ startShadow: vi.fn().mockResolvedValue(undefined), stopShadow: vi.fn(), updateRealtimeInstructions: vi.fn(), getNextGeneration: () => 1, now: () => 5_000 })
    const brief = createDefaultMeetingBrief()
    const profile = createDefaultShadowProfile()
    await service.start({ meetingSessionId: 'session-3', recordingEnabledAtStart: false, retainCoachHistory: false, brief, profile })
    expect(service.interrupt()).toMatchObject({ run: { status: 'INTERRUPTED', interruptedAt: 5_000, endedAt: 5_000 } })
    expect(db.updateShadowRun).toHaveBeenLastCalledWith(expect.any(String), { status: 'INTERRUPTED', interruptedAt: 5_000, endedAt: 5_000 })
  })

  it('persists no card text when history retention is disabled', async () => {
    const service = new ShadowRunService({ startShadow: vi.fn().mockResolvedValue(undefined), stopShadow: vi.fn(), updateRealtimeInstructions: vi.fn(), getNextGeneration: () => 1 })
    await service.start({ meetingSessionId: 'session-4', recordingEnabledAtStart: false, retainCoachHistory: false, brief: createDefaultMeetingBrief(), profile: createDefaultShadowProfile() })
    service.applyCoachFrame({ generation: 1, turnId: 'turn-private', topic: 'Private', createdAt: new Date().toISOString(), cards: [{ id: 'private-card', type: 'SAY_NOW', title: 'Private', body: 'Sensitive coach text', rationale: '', priority: 1, confidence: 1, status: 'active', expiresAt: new Date(Date.now() + 10_000).toISOString() }] })
    expect(db.addCoachCardEvent).not.toHaveBeenCalled()
  })
})
