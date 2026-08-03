import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AudioRouter } from '../audio/audioRouter'
import type { AudioFrame, AudioRouteConsumer } from '../audio/types'

function consumer(): AudioRouteConsumer & {
  start: ReturnType<typeof vi.fn>
  stop: ReturnType<typeof vi.fn>
  handleFrame: ReturnType<typeof vi.fn>
} {
  return {
    start: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn().mockResolvedValue(undefined),
    handleFrame: vi.fn(),
  }
}

const frame: AudioFrame = {
  source: 'mic',
  capturedAtMonotonicMs: 10,
  sequence: 1,
  format: 'pcm_s16le',
  sampleRate: 16000,
  channels: 1,
  data: Buffer.alloc(640),
}

describe('AudioRouter', () => {
  let recording: ReturnType<typeof consumer>
  let shadow: ReturnType<typeof consumer>
  let capture: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }
  let router: AudioRouter

  beforeEach(() => {
    recording = consumer()
    shadow = consumer()
    capture = { start: vi.fn(() => true), stop: vi.fn(() => true) }
    router = new AudioRouter({
      capture,
      recording,
      shadow,
      createMeetingId: () => 'meeting-1',
      now: () => 100,
    })
  })

  it('defaults both consents to off without capture, file route or network route', () => {
    expect(router.getState()).toMatchObject({
      recordingEnabled: false,
      shadowEnabled: false,
      captureActive: false,
      meetingId: null,
    })
    router.handleFrame(frame)
    expect(capture.start).not.toHaveBeenCalled()
    expect(recording.handleFrame).not.toHaveBeenCalled()
    expect(shadow.handleFrame).not.toHaveBeenCalled()
  })

  it('routes recording-only frames locally and never starts Shadow', async () => {
    await router.setRecordingEnabled(true)
    router.handleFrame(frame)

    expect(capture.start).toHaveBeenCalledTimes(1)
    expect(recording.start).toHaveBeenCalledTimes(1)
    expect(recording.handleFrame).toHaveBeenCalledWith(frame)
    expect(shadow.start).not.toHaveBeenCalled()
    expect(shadow.handleFrame).not.toHaveBeenCalled()
  })

  it('routes Shadow-only frames and never starts Recording', async () => {
    await router.setShadowEnabled(true)
    router.handleFrame(frame)

    expect(capture.start).toHaveBeenCalledTimes(1)
    expect(shadow.start).toHaveBeenCalledTimes(1)
    expect(shadow.handleFrame).toHaveBeenCalledWith(frame)
    expect(recording.start).not.toHaveBeenCalled()
    expect(recording.handleFrame).not.toHaveBeenCalled()
  })

  it('shares one capture while both routes remain independently revocable', async () => {
    await router.setRecordingEnabled(true)
    await router.setShadowEnabled(true)
    router.handleFrame(frame)

    expect(capture.start).toHaveBeenCalledTimes(1)
    expect(recording.handleFrame).toHaveBeenCalledTimes(1)
    expect(shadow.handleFrame).toHaveBeenCalledTimes(1)

    await router.setShadowEnabled(false)
    router.handleFrame({ ...frame, sequence: 2 })
    expect(capture.stop).not.toHaveBeenCalled()
    expect(recording.handleFrame).toHaveBeenCalledTimes(2)
    expect(shadow.handleFrame).toHaveBeenCalledTimes(1)

    await router.setRecordingEnabled(false)
    expect(capture.stop).toHaveBeenCalledTimes(1)
    expect(router.getState()).toMatchObject({
      recordingEnabled: false,
      shadowEnabled: false,
      captureActive: false,
      meetingId: null,
    })
  })

  it('revokes a route before its asynchronous teardown finishes', async () => {
    let finishStop: (() => void) | undefined
    shadow.stop.mockImplementation(() => new Promise<void>((resolve) => { finishStop = resolve }))
    await router.setShadowEnabled(true)

    const stopping = router.setShadowEnabled(false)
    router.handleFrame(frame)
    expect(shadow.handleFrame).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(shadow.stop).toHaveBeenCalled())
    finishStop?.()
    await stopping
  })

  it('keeps the latest intent when opposite transitions are queued', async () => {
    const starting = router.setRecordingEnabled(true)
    const stopping = router.setRecordingEnabled(false)
    const restarting = router.setRecordingEnabled(true)

    await Promise.all([starting, stopping, restarting])
    router.handleFrame(frame)

    expect(router.getState()).toMatchObject({ recordingEnabled: true, recordingStatus: 'on' })
    expect(recording.start).toHaveBeenCalledTimes(2)
    expect(recording.stop).toHaveBeenCalledTimes(1)
    expect(recording.handleFrame).toHaveBeenCalledWith(frame)
  })

  it('rolls back the consumer and meeting when capture fails', async () => {
    capture.start.mockReturnValue(false)

    await expect(router.setRecordingEnabled(true)).rejects.toThrow('capture audio native')
    expect(recording.stop).toHaveBeenCalledWith('START_FAILED')
    expect(router.getState()).toMatchObject({
      recordingEnabled: false,
      captureActive: false,
      meetingId: null,
      recordingStatus: 'error',
    })
  })

  it('serializes simultaneous consent transitions', async () => {
    await Promise.all([
      router.setRecordingEnabled(true),
      router.setShadowEnabled(true),
    ])
    expect(capture.start).toHaveBeenCalledTimes(1)
    expect(router.getState()).toMatchObject({
      recordingEnabled: true,
      shadowEnabled: true,
      captureActive: true,
    })
  })
})
