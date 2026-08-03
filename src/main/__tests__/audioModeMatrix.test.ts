import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AudioRouter } from '../audio/audioRouter'
import type { AudioFrame, AudioRouteConsumer, MeetingAudioState } from '../audio/types'

function frame(sequence: number): AudioFrame {
  return {
    source: sequence % 2 === 0 ? 'system' : 'mic',
    capturedAtMonotonicMs: sequence * 20,
    sequence,
    format: 'pcm_s16le',
    sampleRate: 16000,
    channels: 1,
    data: Buffer.alloc(640, sequence),
  }
}

function consumer(): AudioRouteConsumer & {
  starts: string[]
  stops: string[]
  frames: number[]
} {
  return {
    starts: [],
    stops: [],
    frames: [],
    async start(context) { this.starts.push(context.meetingId) },
    async stop(reason) { this.stops.push(reason) },
    handleFrame(value) { this.frames.push(value.sequence) },
  }
}

describe('Enregistrer × Mode Shadow integrated consent matrix', () => {
  let captureStarts: ReturnType<typeof vi.fn>
  let captureStops: ReturnType<typeof vi.fn>
  let recording: ReturnType<typeof consumer>
  let shadow: ReturnType<typeof consumer>
  let states: MeetingAudioState[]
  let router: AudioRouter

  beforeEach(() => {
    captureStarts = vi.fn(() => true)
    captureStops = vi.fn(() => true)
    recording = consumer()
    shadow = consumer()
    states = []
    router = new AudioRouter({
      capture: { start: captureStarts, stop: captureStops },
      recording,
      shadow,
      createMeetingId: () => 'matrix-meeting',
      now: () => 1000,
      onStateChanged: (state) => states.push(state),
    })
  })

  it('00 — both off: no capture, no artifact and no network audio', () => {
    router.handleFrame(frame(1))
    expect(router.getState()).toMatchObject({
      captureActive: false,
      recordingEnabled: false,
      shadowEnabled: false,
    })
    expect(captureStarts).not.toHaveBeenCalled()
    expect(recording.starts).toEqual([])
    expect(recording.frames).toEqual([])
    expect(shadow.starts).toEqual([])
    expect(shadow.frames).toEqual([])
  })

  it('10 — recording only: local artifact route receives frames, network stays dark', async () => {
    await router.setRecordingEnabled(true)
    router.handleFrame(frame(1))
    expect(recording.starts).toEqual(['matrix-meeting'])
    expect(recording.frames).toEqual([1])
    expect(shadow.starts).toEqual([])
    expect(shadow.frames).toEqual([])
    expect(captureStarts).toHaveBeenCalledOnce()

    await router.setRecordingEnabled(false)
    expect(captureStops).toHaveBeenCalledOnce()
    expect(recording.stops).toEqual(['USER_DISABLED'])
  })

  it('01 — Shadow only: Realtime receives frames and no recording artifact starts', async () => {
    await router.setShadowEnabled(true)
    router.handleFrame(frame(1))
    expect(shadow.starts).toEqual(['matrix-meeting'])
    expect(shadow.frames).toEqual([1])
    expect(recording.starts).toEqual([])
    expect(recording.frames).toEqual([])
    expect(captureStarts).toHaveBeenCalledOnce()

    await router.setShadowEnabled(false)
    expect(captureStops).toHaveBeenCalledOnce()
    expect(shadow.stops).toEqual(['USER_DISABLED'])
  })

  it('11 — both on: one capture fans out, then each consent is revoked independently', async () => {
    await router.setRecordingEnabled(true)
    await router.setShadowEnabled(true)
    expect(captureStarts).toHaveBeenCalledOnce()

    router.handleFrame(frame(1))
    expect(recording.frames).toEqual([1])
    expect(shadow.frames).toEqual([1])

    const stoppingRecording = router.setRecordingEnabled(false)
    router.handleFrame(frame(2))
    await stoppingRecording
    router.handleFrame(frame(3))
    expect(recording.frames).toEqual([1])
    expect(shadow.frames).toEqual([1, 2, 3])
    expect(captureStops).not.toHaveBeenCalled()

    await router.setShadowEnabled(false)
    expect(captureStops).toHaveBeenCalledOnce()
    expect(router.getState()).toMatchObject({
      captureActive: false,
      meetingId: null,
      recordingEnabled: false,
      shadowEnabled: false,
    })
    expect(states.some((state) => state.recordingEnabled && state.shadowEnabled)).toBe(true)
  })
})
