import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AudioFrame } from '../audio/types'
import type { RealtimeConnectionState, RealtimeDiagnostics, RealtimeServerEvent } from '../realtime/openAIRealtimeClient'
import { ReconnectPolicy } from '../realtime/reconnectPolicy'
import { SessionRotation } from '../realtime/sessionRotation'
import { ShadowSession } from '../realtime/shadowSession'

class FakeClient {
  connected = false
  connect = vi.fn(async (_args: { apiKey: string; instructions: string }) => { this.connected = true })
  disconnect = vi.fn(() => { this.connected = false })
  appendAudio = vi.fn(() => this.connected)
  createOobResponse = vi.fn(() => 'event-1')
  cancelResponse = vi.fn()
  stateListeners = new Set<(state: RealtimeConnectionState, error?: string) => void>()
  eventListeners = new Set<(event: RealtimeServerEvent) => void>()
  onStateChanged(listener: (state: RealtimeConnectionState, error?: string) => void) { this.stateListeners.add(listener); return () => this.stateListeners.delete(listener) }
  onEvent(listener: (event: RealtimeServerEvent) => void) { this.eventListeners.add(listener); return () => this.eventListeners.delete(listener) }
  emitState(state: RealtimeConnectionState, error?: string) { for (const listener of this.stateListeners) listener(state, error) }
  getDiagnostics(): RealtimeDiagnostics { return { state: this.connected ? 'connected' : 'idle', audioChunksSent: 0, audioChunksDropped: 0, eventsReceived: 0, protocolErrors: 0, connectedAt: null, connectionsOpened: this.connect.mock.calls.length } }
}

const adapter = () => ({ reset: vi.fn(), push: vi.fn(() => [Buffer.alloc(960)]) })
const context = { meetingId: 'meeting-1', startedAt: 1 }

describe('ShadowSession resilience', () => {
  beforeEach(() => { vi.useFakeTimers() })

  it('rotates proactively and reinjects only brief plus compact state', async () => {
    const client = new FakeClient()
    const audioAdapter = adapter()
    const session = new ShadowSession({
      getApiKey: () => 'test-only-key',
      client: client as never,
      adapter: audioAdapter as never,
      rotation: new SessionRotation({ maxSessionAgeMs: 1_000 }),
      getBrief: () => brief(),
      meetingStateStore: { getSnapshot: () => ({ version: 3, topic: 'Budget', sourceHint: 'system', agenda: [], decisions: ['Décision A'], openQuestions: ['Question B'], updatedAt: '2026-08-03T00:00:00.000Z' }), setSourceHint: vi.fn() } as never,
    })
    await session.start(context)
    expect(client.connect).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(client.disconnect).toHaveBeenCalledOnce()
    expect(client.connect).toHaveBeenCalledTimes(2)
    const instructions = client.connect.mock.calls[1][0].instructions
    expect(instructions).toContain('SNAPSHOT COMPACT DE REPRISE')
    expect(instructions).toContain('Décision A')
    expect(instructions).not.toContain('"transcript"')
    expect(audioAdapter.reset).toHaveBeenCalled()
    await session.stop('USER_DISABLED')
  })

  it('drops current audio during reconnect without replaying it afterwards', async () => {
    const client = new FakeClient()
    const audioAdapter = adapter()
    const states: RealtimeConnectionState[] = []
    const session = new ShadowSession({
      getApiKey: () => 'test-only-key', client: client as never, adapter: audioAdapter as never,
      reconnectPolicy: new ReconnectPolicy({ baseDelayMs: 100, jitterRatio: 0 }),
      rotation: new SessionRotation({ maxSessionAgeMs: 10_000 }),
      onConnectionState: (state) => states.push(state),
    })
    await session.start(context)
    client.connected = false
    client.emitState('idle', 'network lost')
    session.handleFrame(frame(1))
    expect(client.appendAudio).toHaveBeenCalledOnce()
    expect(client.appendAudio.mock.results[0].value).toBe(false)
    await vi.advanceTimersByTimeAsync(100)
    expect(client.connect).toHaveBeenCalledTimes(2)
    expect(client.appendAudio).toHaveBeenCalledOnce()
    expect(states).toContain('suspended')
    await session.stop('USER_DISABLED')
  })

  it('cancels a pending reconnect immediately when consent is revoked', async () => {
    const client = new FakeClient()
    const session = new ShadowSession({
      getApiKey: () => 'test-only-key', client: client as never, adapter: adapter() as never,
      reconnectPolicy: new ReconnectPolicy({ baseDelayMs: 100, jitterRatio: 0 }),
      rotation: new SessionRotation({ maxSessionAgeMs: 10_000 }),
    })
    await session.start(context)
    client.emitState('idle')
    await session.stop('USER_DISABLED')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(client.connect).toHaveBeenCalledOnce()
  })

  it('stops after the bounded reconnect budget instead of looping forever', async () => {
    const client = new FakeClient()
    const messages: string[] = []
    const session = new ShadowSession({
      getApiKey: () => 'test-only-key', client: client as never, adapter: adapter() as never,
      reconnectPolicy: new ReconnectPolicy({ maxAttempts: 3, baseDelayMs: 10, maxDelayMs: 40, jitterRatio: 0 }),
      rotation: new SessionRotation({ maxSessionAgeMs: 10_000 }),
      onConnectionState: (_state, error) => { if (error) messages.push(error) },
    })
    await session.start(context)
    client.connect.mockImplementation(async () => { throw new Error('network unavailable') })
    client.emitState('idle', 'network unavailable')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(client.connect).toHaveBeenCalledTimes(4)
    expect(messages.at(-1)).toContain('après 3 tentatives')
    await session.stop('USER_DISABLED')
  })
})

function frame(sequence: number): AudioFrame {
  return { source: 'system', capturedAtMonotonicMs: sequence * 20, sequence, format: 'pcm_s16le', sampleRate: 16000, channels: 1, data: Buffer.alloc(640) }
}

function brief() {
  return {
    version: 1 as const, id: 'brief', revision: 1, objective: 'Décider', successDefinition: 'Décision prise', expectedOutcomes: [],
    identity: { role: 'Utilisateur', authority: '', interests: [], constraints: [], tone: 'direct', forbiddenCommitments: [] },
    agenda: [], participants: [], questions: { required: [], preferred: [], forbidden: [], sensitive: [] },
    context: { modeId: null, vocabulary: [], notes: '' }, display: { density: 'balanced' as const, enabledCardTypes: ['SAY_NOW' as const], retentionSeconds: 60 }, updatedAt: '2026-08-03T00:00:00.000Z',
  }
}
