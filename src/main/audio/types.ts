export type AudioSource = 'mic' | 'system'

export interface AudioFrame {
  source: AudioSource
  capturedAtMonotonicMs: number
  sequence: number
  format: 'pcm_s16le'
  sampleRate: 16000
  channels: 1
  data: Buffer
}

export interface ConsentState {
  recordingEnabled: boolean
  shadowEnabled: boolean
}

export type AudioRouteName = 'recording' | 'shadow'

export type AudioRouteStatus = 'off' | 'starting' | 'on' | 'stopping' | 'error'

export interface MeetingAudioState extends ConsentState {
  captureActive: boolean
  meetingId: string | null
  recordingStatus: AudioRouteStatus
  shadowStatus: AudioRouteStatus
  shadowConnection: 'idle' | 'connecting' | 'connected' | 'suspended' | 'error'
  lastError?: string
}

export interface AudioRouteContext {
  meetingId: string
  startedAt: number
}

export interface AudioRouteConsumer {
  start(context: AudioRouteContext): Promise<void>
  stop(reason: string): Promise<void>
  handleFrame(frame: AudioFrame): void
}

export interface AudioCaptureControl {
  start(): boolean
  stop(): boolean
}

export interface AudioRouterDependencies {
  capture: AudioCaptureControl
  recording: AudioRouteConsumer
  shadow: AudioRouteConsumer
  createMeetingId: () => string
  now: () => number
  onStateChanged?: (state: MeetingAudioState) => void
}
