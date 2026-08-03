import { rmSync } from 'fs'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { createDefaultMeetingBrief } from '../meeting/types'
import { createDefaultShadowProfile } from '../meeting/shadowProfileService'

const testDirectory = vi.hoisted(() => `/tmp/raven-shadow-db-${process.pid}-${Date.now()}`)
vi.mock('electron', () => ({ app: { getPath: () => testDirectory } }))
vi.mock('../logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }))

import { databaseService } from '../services/database'

describe('Shadow SQLite journal integration', () => {
  afterAll(() => {
    databaseService.close()
    rmSync(testDirectory, { recursive: true, force: true })
  })

  it('migrates, round-trips a run and cascades it with its meeting session', () => {
    databaseService.initialize()
    databaseService.createSession({ id: 'meeting-1', title: 'Shadow test', transcript: [], aiResponses: [], summary: null, insightsJson: null, modeId: null, durationSeconds: 0, startedAt: 1_000, endedAt: 2_000 })
    const profile = createDefaultShadowProfile('2026-08-03T14:00:00.000Z')
    const brief = createDefaultMeetingBrief('2026-08-03T14:00:00.000Z')
    databaseService.saveShadowProfile(profile)
    databaseService.createShadowRun({ id: 'run-1', meetingSessionId: 'meeting-1', status: 'ENDED', recordingEnabledAtStart: false, retainCoachHistory: true, startedAt: 1_100, endedAt: 1_900, interruptedAt: null })
    databaseService.addShadowConfigRevision({ id: 'revision-1', runId: 'run-1', revision: 1, source: 'MANUAL', briefSnapshot: brief, profileSnapshot: profile, status: 'ACTIVE', createdAt: 1_100, effectiveFromGeneration: 1 })
    expect(databaseService.addCoachCardEvent({ id: 'event-1', runId: 'run-1', configRevision: 1, turnId: 'turn-1', generation: 1, cardId: 'card-1', cardType: 'ASK', eventType: 'CREATED', text: 'Quelle est la réussite attendue ?', rationale: 'Critère manquant', evidence: [], priority: 80, confidence: 0.9, generatedAt: 1_200, displayedAt: 1_210, userActionAt: null })).toBe(true)
    expect(databaseService.addCoachCardEvent({ id: 'event-1', runId: 'run-1', configRevision: 1, turnId: 'turn-1', generation: 1, cardId: 'card-1', cardType: 'ASK', eventType: 'CREATED', text: 'replay', rationale: '', evidence: [], priority: 0, confidence: 0, generatedAt: 1_200, displayedAt: null, userActionAt: null })).toBe(false)

    const history = databaseService.getShadowHistoryForSession('meeting-1')
    expect(history).toMatchObject({ runs: [{ id: 'run-1' }], revisions: [{ revision: 1, briefSnapshot: { version: 2 } }], events: [{ id: 'event-1', text: 'Quelle est la réussite attendue ?' }] })
    expect(databaseService.deleteSession('meeting-1')).toBe(true)
    expect(databaseService.getShadowHistoryForSession('meeting-1')).toBeNull()
  })
})
