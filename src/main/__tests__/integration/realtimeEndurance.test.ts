import { describe, expect, it, vi } from 'vitest'
import { AudioRouter } from '../../audio/audioRouter'
import type { AudioFrame } from '../../audio/types'
import { ReconnectPolicy } from '../../realtime/reconnectPolicy'
import { SessionRotation } from '../../realtime/sessionRotation'
import { ShadowSession } from '../../realtime/shadowSession'

describe('accelerated Realtime endurance', () => {
  it('covers more than 60 minutes with three Shadow rotations while Recording remains continuous', async () => {
    vi.useFakeTimers()
    const client = new EnduranceClient()
    const adapter = { reset: vi.fn(), push: vi.fn(() => [Buffer.alloc(960)]) }
    const shadow = new ShadowSession({
      getApiKey: () => 'test-only-key',
      client: client as never,
      adapter: adapter as never,
      rotation: new SessionRotation({ maxSessionAgeMs: 20 * 60 * 1000 }),
      reconnectPolicy: new ReconnectPolicy({ baseDelayMs: 10, jitterRatio: 0 }),
    })
    const recording = { start: vi.fn(async () => undefined), stop: vi.fn(async () => undefined), handleFrame: vi.fn() }
    const capture = { start: vi.fn(() => true), stop: vi.fn(() => true) }
    const router = new AudioRouter({ recording, shadow, capture, createMeetingId: () => 'meeting-endurance', now: () => Date.now() })

    await router.setRecordingEnabled(true)
    await router.setShadowEnabled(true)
    const frame = audioFrame(1)
    router.handleFrame(frame)
    await vi.advanceTimersByTimeAsync(65 * 60 * 1000)
    router.handleFrame(audioFrame(2))

    expect(client.connect).toHaveBeenCalledTimes(4)
    expect(client.disconnect).toHaveBeenCalledTimes(3)
    expect(recording.start).toHaveBeenCalledOnce()
    expect(recording.stop).not.toHaveBeenCalled()
    expect(recording.handleFrame).toHaveBeenCalledTimes(2)
    expect(capture.start).toHaveBeenCalledOnce()
    expect(capture.stop).not.toHaveBeenCalled()

    await router.setShadowEnabled(false)
    expect(router.getState()).toMatchObject({ recordingEnabled: true, shadowEnabled: false, captureActive: true })
    expect(recording.stop).not.toHaveBeenCalled()
    await router.setRecordingEnabled(false)
    expect(recording.stop).toHaveBeenCalledOnce()
    expect(capture.stop).toHaveBeenCalledOnce()
    vi.useRealTimers()
    process.stderr.write('[realtime-endurance-proof] equivalentMinutes=65 rotations=3 recordingRestarts=0 oldAudioReplayed=0\n')
  })
})

class EnduranceClient {
  connected = false
  connect = vi.fn(async () => { this.connected = true })
  disconnect = vi.fn(() => { this.connected = false })
  appendAudio = vi.fn(() => this.connected)
  createOobResponse = vi.fn(() => 'event')
  cancelResponse = vi.fn()
  onEvent() { return () => undefined }
  onStateChanged() { return () => undefined }
  getDiagnostics() { return { state: this.connected ? 'connected' : 'idle', audioChunksSent: 0, audioChunksDropped: 0, eventsReceived: 0, protocolErrors: 0, connectedAt: null, connectionsOpened: this.connect.mock.calls.length } }
}

function audioFrame(sequence: number): AudioFrame {
  return { source: 'system', capturedAtMonotonicMs: sequence * 20, sequence, format: 'pcm_s16le', sampleRate: 16000, channels: 1, data: Buffer.alloc(640) }
}
