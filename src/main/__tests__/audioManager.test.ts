import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AudioFrame } from '../audio/types'

const { handlers } = vi.hoisted(() => ({
  handlers: {} as Record<string, (...args: unknown[]) => unknown>,
}))

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => '/tmp/raven-audio-manager-test') },
  BrowserWindow: vi.fn(),
  ipcMain: {
    handle: vi.fn((channel: string, handler: (...args: unknown[]) => unknown) => {
      handlers[channel] = handler
    }),
  },
}))

const {
  mockSetCaptureExitCallback,
  mockSetProcessedAudioCallback,
  mockStartCapture,
  mockStopCapture,
} = vi.hoisted(() => ({
  mockSetCaptureExitCallback: vi.fn(),
  mockSetProcessedAudioCallback: vi.fn(),
  mockStartCapture: vi.fn(() => true),
  mockStopCapture: vi.fn(() => true),
}))

vi.mock('../systemAudioNative', () => ({
  setCaptureExitCallback: mockSetCaptureExitCallback,
  setProcessedAudioCallback: mockSetProcessedAudioCallback,
  startCapture: mockStartCapture,
  stopCapture: mockStopCapture,
}))

const { recording, recordingOptions } = vi.hoisted(() => ({
  recording: {
    handleFrame: vi.fn(),
    start: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn().mockResolvedValue(undefined),
  },
  recordingOptions: {
    current: null as null | {
      onError?: (error: Error) => void
      onFinalized?: (finalization: unknown) => void
    },
  },
}))

vi.mock('../audio/recordingRoute', () => ({
  RecordingRoute: vi.fn(function (options: typeof recordingOptions.current) {
    recordingOptions.current = options
    return recording
  }),
}))

const postMeeting = vi.hoisted(() => ({
  enqueue: vi.fn(),
  process: vi.fn(),
  retry: vi.fn(),
  resumePending: vi.fn().mockResolvedValue([]),
}))
vi.mock('../postmeeting/postMeetingProcessor', () => ({
  PostMeetingProcessor: vi.fn(function () { return postMeeting }),
}))

const mockRecoverInterrupted = vi.hoisted(() => vi.fn().mockResolvedValue({
  recovered: [], skipped: [], errors: [],
}))
const mockDeleteRecording = vi.hoisted(() => vi.fn(() => true))
vi.mock('../audio/recordingRecovery', () => ({
  recoverInterruptedRecordings: mockRecoverInterrupted,
  deleteRecordingDirectory: mockDeleteRecording,
}))

const { shadow, shadowOptions } = vi.hoisted(() => ({
  shadow: {
    handleFrame: vi.fn(),
    start: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn().mockResolvedValue(undefined),
    updateConfiguration: vi.fn().mockResolvedValue(undefined),
    getNextGeneration: vi.fn(() => 1),
  },
  shadowOptions: {
    current: null as null | {
      onConnectionState?: (state: string, error?: string) => void
      onGhostReplyDelta?: (delta: unknown) => void
      onMetric?: (metric: unknown) => void
    },
  },
}))

vi.mock('../realtime/shadowSession', () => ({
  ShadowSession: vi.fn(function (options: typeof shadowOptions.current) {
    shadowOptions.current = options
    return shadow
  }),
}))

const mockCheckPermissions = vi.hoisted(() => vi.fn(() => ({ ok: true, missing: [] as string[] })))
const mockRequestMicrophoneAccess = vi.hoisted(() => vi.fn().mockResolvedValue(true))

vi.mock('../permissions', () => ({
  checkPermissionsForRecording: mockCheckPermissions,
  requestMicrophoneAccess: mockRequestMicrophoneAccess,
}))

const mockGetSetting = vi.hoisted(() => vi.fn(() => 'sk-test'))
vi.mock('../store', () => ({ getSetting: mockGetSetting }))

const mockDatabase = vi.hoisted(() => ({
  createSession: vi.fn((session: unknown) => session),
  updateSession: vi.fn(),
  saveShadowProfile: vi.fn(),
  createShadowRun: vi.fn(),
  updateShadowRun: vi.fn(),
  addShadowConfigRevision: vi.fn(),
  setShadowConfigRevisionStatus: vi.fn(),
  addCoachCardEvent: vi.fn(),
  getShadowHistoryForSession: vi.fn(() => null),
  recoverInterruptedShadowRuns: vi.fn(() => 0),
}))
vi.mock('../services/database', () => ({ databaseService: mockDatabase }))

const mockUpdateTrayRecordingState = vi.hoisted(() => vi.fn())
vi.mock('../trayManager', () => ({ updateTrayRecordingState: mockUpdateTrayRecordingState }))

vi.mock('../logger', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  }),
}))

import { AudioManager } from '../audioManager'

const originalPlatform = process.platform

function frame(sequence = 1): AudioFrame {
  return {
    source: 'mic',
    capturedAtMonotonicMs: 100,
    sequence,
    format: 'pcm_s16le',
    sampleRate: 16000,
    channels: 1,
    data: Buffer.alloc(640),
  }
}

function attachWindows(manager: AudioManager) {
  const dashboardSend = vi.fn()
  const overlaySend = vi.fn()
  manager.setWindows(
    { isDestroyed: () => false, webContents: { send: dashboardSend } } as never,
    { isDestroyed: () => false, webContents: { send: overlaySend } } as never,
  )
  dashboardSend.mockClear()
  overlaySend.mockClear()
  return { dashboardSend, overlaySend }
}

async function invoke(channel: string, ...args: unknown[]) {
  return handlers[channel]({}, ...args) as Promise<{
    success: boolean
    error?: string
    state: ReturnType<AudioManager['getState']>
  }>
}

async function startShadow() {
  const preparation = await handlers['shadow:get-preparation']({})
  return invoke('shadow:start', preparation)
}

async function endShadow() {
  return invoke('shadow:end')
}

describe('AudioManager meeting audio boundary', () => {
  let manager: AudioManager

  beforeEach(() => {
    vi.clearAllMocks()
    Object.keys(handlers).forEach((key) => delete handlers[key])
    mockStartCapture.mockReturnValue(true)
    mockStopCapture.mockReturnValue(true)
    recording.start.mockResolvedValue(undefined)
    recording.stop.mockResolvedValue(undefined)
    shadow.start.mockResolvedValue(undefined)
    shadow.stop.mockResolvedValue(undefined)
    mockCheckPermissions.mockReturnValue({ ok: true, missing: [] })
    mockRequestMicrophoneAccess.mockResolvedValue(true)
    postMeeting.resumePending.mockResolvedValue([])
    mockRecoverInterrupted.mockResolvedValue({ recovered: [], skipped: [], errors: [] })
    Object.defineProperty(process, 'platform', { configurable: true, value: 'linux' })
    manager = new AudioManager()
  })

  afterEach(() => {
    Object.defineProperty(process, 'platform', { configurable: true, value: originalPlatform })
  })

  it('registers only the explicit meeting controls', () => {
    expect(handlers['meeting:get-audio-state']).toBeDefined()
    expect(handlers['meeting:set-recording-enabled']).toBeDefined()
    expect(handlers['meeting:set-shadow-enabled']).toBeDefined()
    expect(handlers['meeting:end']).toBeDefined()
    expect(handlers['audio:start-recording']).toBeUndefined()
    expect(handlers['audio:get-transcript']).toBeUndefined()
  })

  it('starts with both consent routes disabled', () => {
    expect(manager.getState()).toEqual(expect.objectContaining({
      captureActive: false,
      meetingId: null,
      recordingEnabled: false,
      shadowEnabled: false,
    }))
    expect(manager.getIsRecording()).toBe(false)
  })

  it('opens and edits preparation without starting capture or Realtime', async () => {
    const preparation = await handlers['shadow:get-preparation']({}) as { brief: unknown; profile: unknown; retainCoachHistory: boolean }
    expect(preparation).toMatchObject({ retainCoachHistory: true })
    await handlers['shadow:save-default']({}, preparation)
    expect(mockStartCapture).not.toHaveBeenCalled()
    expect(shadow.start).not.toHaveBeenCalled()
    expect(manager.getState()).toMatchObject({ captureActive: false, shadowEnabled: false })
  })

  it('rejects ambiguous non-boolean toggle payloads', async () => {
    const result = await invoke('meeting:set-recording-enabled', 'true')
    expect(result).toMatchObject({ success: false, error: expect.stringContaining('booléen') })
    expect(mockStartCapture).not.toHaveBeenCalled()
  })

  it('runs recording alone without starting Shadow', async () => {
    const result = await invoke('meeting:set-recording-enabled', true)
    expect(result).toMatchObject({ success: true, state: { recordingEnabled: true, shadowEnabled: false } })
    expect(recording.start).toHaveBeenCalledOnce()
    expect(shadow.start).not.toHaveBeenCalled()
    expect(mockStartCapture).toHaveBeenCalledOnce()
    expect(manager.getIsRecording()).toBe(true)
  })

  it('runs Shadow alone without creating a recording artifact', async () => {
    const result = await startShadow()
    expect(result).toMatchObject({ success: true, state: { recordingEnabled: false, shadowEnabled: true } })
    expect(shadow.start).toHaveBeenCalledOnce()
    expect(recording.start).not.toHaveBeenCalled()
    expect(mockStartCapture).toHaveBeenCalledOnce()
    expect(mockDatabase.createShadowRun.mock.invocationCallOrder[0]).toBeLessThan(shadow.start.mock.invocationCallOrder[0])
  })

  it('shares one capture while both routes are active', async () => {
    await invoke('meeting:set-recording-enabled', true)
    await startShadow()
    expect(mockStartCapture).toHaveBeenCalledOnce()

    await invoke('meeting:set-recording-enabled', false)
    expect(recording.stop).toHaveBeenCalledOnce()
    expect(shadow.stop).not.toHaveBeenCalled()
    expect(mockStopCapture).not.toHaveBeenCalled()
    expect(manager.getState()).toMatchObject({ captureActive: true, shadowEnabled: true })

    await endShadow()
    expect(shadow.stop).toHaveBeenCalledOnce()
    expect(mockStopCapture).toHaveBeenCalledOnce()
  })

  it('routes AudioFrame only to consented consumers', async () => {
    const callback = mockSetProcessedAudioCallback.mock.calls.at(-1)?.[0] as (value: AudioFrame) => void
    await invoke('meeting:set-recording-enabled', true)
    callback(frame())
    expect(recording.handleFrame).toHaveBeenCalledOnce()
    expect(shadow.handleFrame).not.toHaveBeenCalled()

    await startShadow()
    callback(frame(2))
    expect(recording.handleFrame).toHaveBeenCalledTimes(2)
    expect(shadow.handleFrame).toHaveBeenCalledOnce()

    await invoke('meeting:set-recording-enabled', false)
    callback(frame(3))
    expect(recording.handleFrame).toHaveBeenCalledTimes(2)
    expect(shadow.handleFrame).toHaveBeenCalledTimes(2)
  })

  it('rolls back the first route if native capture cannot start', async () => {
    mockStartCapture.mockReturnValue(false)
    const result = await invoke('meeting:set-recording-enabled', true)
    expect(result.success).toBe(false)
    expect(recording.stop).toHaveBeenCalledOnce()
    expect(manager.getState()).toMatchObject({ captureActive: false, recordingEnabled: false })
  })

  it('rolls back capture if the first Shadow startup fails', async () => {
    shadow.start.mockRejectedValueOnce(new Error('Realtime unavailable'))
    const result = await startShadow()
    expect(result).toMatchObject({ success: false, error: 'Realtime unavailable' })
    expect(mockStartCapture).not.toHaveBeenCalled()
    expect(manager.getState()).toMatchObject({ captureActive: false, shadowEnabled: false })
  })

  it('broadcasts safe state to dashboard and overlay', async () => {
    const { dashboardSend, overlaySend } = attachWindows(manager)
    await invoke('meeting:set-recording-enabled', true)
    for (const send of [dashboardSend, overlaySend]) {
      expect(send).toHaveBeenCalledWith(
        'meeting:audio-state-changed',
        expect.objectContaining({ recordingEnabled: true, shadowEnabled: false }),
      )
    }
    expect(mockUpdateTrayRecordingState).toHaveBeenLastCalledWith(true)
  })

  it('propagates only safe Shadow deltas and connection diagnostics', async () => {
    const { overlaySend } = attachWindows(manager)
    shadowOptions.current?.onConnectionState?.('connected')
    shadowOptions.current?.onGhostReplyDelta?.({ responseId: 'response-1', delta: 'Bonjour' })
    shadowOptions.current?.onMetric?.({ responseId: 'response-1', latencyMs: 42 })

    expect(overlaySend).toHaveBeenCalledWith('shadow:connection-state', { connection: 'connected' })
    expect(overlaySend).toHaveBeenCalledWith('shadow:ghost-reply-delta', expect.objectContaining({ responseId: 'response-1' }))
    expect(overlaySend).toHaveBeenCalledWith('shadow:response-metric', expect.objectContaining({ latencyMs: 42 }))
    expect(JSON.stringify(overlaySend.mock.calls)).not.toContain('sk-test')
  })

  it('enqueues post-meeting work only after the local recording finalizes', () => {
    const { overlaySend } = attachWindows(manager)
    const finalization = {
      meetingId: 'meeting-1',
      directory: '/tmp/meeting-1',
      manifestPath: '/tmp/meeting-1/manifest.json',
      assets: [],
      recovered: false,
      stopReason: 'USER_DISABLED',
    }
    recordingOptions.current?.onFinalized?.(finalization)
    expect(postMeeting.enqueue).toHaveBeenCalledWith(finalization)
    expect(overlaySend).toHaveBeenCalledWith(
      'meeting:recording-finalized',
      expect.objectContaining({ meetingId: 'meeting-1' }),
    )
  })

  it('recovers local recordings before enqueueing their post-meeting jobs', async () => {
    const recovered = {
      meetingId: 'recovered-1',
      directory: '/tmp/recovered-1',
      manifestPath: '/tmp/recovered-1/manifest.json',
      assets: [],
      recovered: true,
      stopReason: 'RECOVERED_AFTER_CRASH',
    }
    mockRecoverInterrupted.mockResolvedValueOnce({ recovered: [recovered], skipped: [], errors: [] })
    await manager.initialize()
    expect(postMeeting.resumePending).toHaveBeenCalledOnce()
    expect(postMeeting.enqueue).toHaveBeenCalledWith(recovered)
  })

  it('revokes recording after a local write error without stopping Shadow', async () => {
    await invoke('meeting:set-recording-enabled', true)
    await startShadow()
    recordingOptions.current?.onError?.(new Error('disk full'))
    await vi.waitFor(() => expect(manager.getState().recordingEnabled).toBe(false))
    expect(manager.getState().shadowEnabled).toBe(true)
    expect(mockStopCapture).not.toHaveBeenCalled()
  })

  it('checks the two macOS capture permissions before either route starts', async () => {
    Object.defineProperty(process, 'platform', { configurable: true, value: 'darwin' })
    mockCheckPermissions.mockReturnValue({ ok: false, missing: ['screen'] })
    const result = await startShadow()
    expect(result).toMatchObject({ success: false, error: expect.stringContaining('Enregistrement de l’écran') })
    expect(shadow.start).not.toHaveBeenCalled()
  })

  it('requests microphone access on macOS and stops if it is denied', async () => {
    Object.defineProperty(process, 'platform', { configurable: true, value: 'darwin' })
    mockCheckPermissions.mockReturnValue({ ok: false, missing: ['microphone'] })
    mockRequestMicrophoneAccess.mockResolvedValue(false)
    const result = await invoke('meeting:set-recording-enabled', true)
    expect(mockRequestMicrophoneAccess).toHaveBeenCalledOnce()
    expect(result).toMatchObject({ success: false, error: expect.stringContaining('microphone') })
  })

  it('stops both routes when native capture exits', async () => {
    const { overlaySend } = attachWindows(manager)
    await invoke('meeting:set-recording-enabled', true)
    await startShadow()
    const callback = mockSetCaptureExitCallback.mock.calls.at(-1)?.[0] as (reason: { stderrTail: string }) => void
    callback({ stderrTail: 'SCStream exited' })

    await vi.waitFor(() => expect(manager.getState().captureActive).toBe(false))
    expect(recording.stop).toHaveBeenCalled()
    expect(shadow.stop).toHaveBeenCalled()
    expect(overlaySend).toHaveBeenCalledWith(
      'overlay:notification',
      expect.objectContaining({ title: 'Capture audio interrompue' }),
    )
  })

  it('meeting:end and shutdown are idempotent terminal transitions', async () => {
    await invoke('meeting:set-recording-enabled', true)
    await startShadow()
    const ended = await invoke('meeting:end')
    expect(ended).toMatchObject({ success: true, state: { captureActive: false } })
    await expect(manager.shutdown()).resolves.toBeUndefined()
    expect(manager.getState()).toMatchObject({ recordingEnabled: false, shadowEnabled: false })
  })
})
