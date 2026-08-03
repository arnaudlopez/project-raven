import type {
  AudioFrame,
  AudioRouteConsumer,
  AudioRouteName,
  AudioRouteStatus,
  AudioRouterDependencies,
  MeetingAudioState,
} from './types'

const INITIAL_STATE: MeetingAudioState = {
  recordingEnabled: false,
  shadowEnabled: false,
  captureActive: false,
  meetingId: null,
  recordingStatus: 'off',
  shadowStatus: 'off',
  shadowConnection: 'idle',
}

export class AudioRouter {
  private state: MeetingAudioState = { ...INITIAL_STATE }
  private transition = Promise.resolve()
  private readonly intent: Record<AudioRouteName, { enabled: boolean; generation: number }> = {
    recording: { enabled: false, generation: 0 },
    shadow: { enabled: false, generation: 0 },
  }

  constructor(private readonly deps: AudioRouterDependencies) {}

  getState(): MeetingAudioState {
    return { ...this.state }
  }

  setRecordingEnabled(enabled: boolean): Promise<MeetingAudioState> {
    return this.requestRouteState('recording', enabled)
  }

  setShadowEnabled(enabled: boolean): Promise<MeetingAudioState> {
    return this.requestRouteState('shadow', enabled)
  }

  setShadowConnection(connection: MeetingAudioState['shadowConnection'], error?: string): void {
    this.state.shadowConnection = connection
    if (error) this.state.lastError = error
    this.emit()
  }

  handleFrame(frame: AudioFrame): void {
    if (!this.state.captureActive) return
    if (this.intent.recording.enabled && this.state.recordingStatus === 'on') {
      this.deps.recording.handleFrame(frame)
    }
    if (this.intent.shadow.enabled && this.state.shadowStatus === 'on') {
      this.deps.shadow.handleFrame(frame)
    }
  }

  handleCaptureExit(reason: string): Promise<MeetingAudioState> {
    this.replaceIntent('recording', false)
    this.replaceIntent('shadow', false)
    this.emit()
    return this.enqueue(async () => {
      this.state.captureActive = false
      this.state.lastError = reason
      await Promise.allSettled([
        this.stopConsumer('recording', reason),
        this.stopConsumer('shadow', reason),
      ])
      this.state.recordingEnabled = false
      this.state.shadowEnabled = false
      this.state.recordingStatus = 'off'
      this.state.shadowStatus = 'off'
      this.state.shadowConnection = 'idle'
      this.finishMeetingIfIdle()
      this.emit()
      return this.getState()
    })
  }

  stopAll(reason = 'MEETING_ENDED'): Promise<MeetingAudioState> {
    this.replaceIntent('recording', false)
    this.replaceIntent('shadow', false)
    this.emit()
    return this.enqueue(async () => {
      await this.disableRoute('shadow', reason)
      await this.disableRoute('recording', reason)
      return this.getState()
    })
  }

  private enqueue(operation: () => Promise<MeetingAudioState>): Promise<MeetingAudioState> {
    const result = this.transition.then(operation, operation)
    this.transition = result.then(() => undefined, () => undefined)
    return result
  }

  private requestRouteState(route: AudioRouteName, enabled: boolean): Promise<MeetingAudioState> {
    const generation = this.replaceIntent(route, enabled)
    this.emit()
    return this.enqueue(() => this.setRouteEnabled(route, enabled, generation))
  }

  private async setRouteEnabled(
    route: AudioRouteName,
    enabled: boolean,
    generation: number,
  ): Promise<MeetingAudioState> {
    const status = route === 'recording' ? this.state.recordingStatus : this.state.shadowStatus
    if (enabled) {
      if (status !== 'on') await this.enableRoute(route, generation)
    } else {
      if (status !== 'off') await this.disableRoute(route, 'USER_DISABLED')
    }
    return this.getState()
  }

  private async enableRoute(route: AudioRouteName, generation: number): Promise<void> {
    const consumer = this.consumer(route)
    this.setRouteStatus(route, 'starting')
    this.state.lastError = undefined
    this.ensureMeeting()
    this.emit()

    try {
      await consumer.start({
        meetingId: this.state.meetingId!,
        startedAt: this.deps.now(),
      })

      if (!this.state.captureActive) {
        const started = this.deps.capture.start()
        if (!started) throw new Error('La capture audio native n’a pas pu démarrer.')
        this.state.captureActive = true
      }

      this.setRouteStatus(route, 'on')
      this.emit()
    } catch (error) {
      await consumer.stop('START_FAILED').catch(() => undefined)
      if (this.intent[route].generation === generation) {
        this.intent[route].enabled = false
        this.setRouteEnabledFlag(route, false)
      }
      this.setRouteStatus(route, 'error')
      this.state.lastError = error instanceof Error ? error.message : String(error)
      if (!this.anyRouteEnabled() && this.state.captureActive) {
        this.deps.capture.stop()
        this.state.captureActive = false
      }
      this.finishMeetingIfIdle()
      this.emit()
      throw error
    }
  }

  private async disableRoute(route: AudioRouteName, reason: string): Promise<void> {
    const enabled = route === 'recording'
      ? this.state.recordingEnabled
      : this.state.shadowEnabled
    const status = route === 'recording'
      ? this.state.recordingStatus
      : this.state.shadowStatus
    if (!enabled && status === 'off') return

    // Revoke consent before awaiting teardown so no subsequent frame reaches
    // the route while a socket or file descriptor is closing.
    this.setRouteStatus(route, 'stopping')
    this.emit()

    await this.stopConsumer(route, reason)
    this.setRouteStatus(route, 'off')
    if (route === 'shadow') this.state.shadowConnection = 'idle'

    if (!this.anyRouteEnabled() && this.state.captureActive) {
      this.deps.capture.stop()
      this.state.captureActive = false
    }
    this.finishMeetingIfIdle()
    this.emit()
  }

  private async stopConsumer(route: AudioRouteName, reason: string): Promise<void> {
    try {
      await this.consumer(route).stop(reason)
    } catch (error) {
      this.state.lastError = error instanceof Error ? error.message : String(error)
    }
  }

  private consumer(route: AudioRouteName): AudioRouteConsumer {
    return route === 'recording' ? this.deps.recording : this.deps.shadow
  }

  private setRouteEnabledFlag(route: AudioRouteName, enabled: boolean): void {
    if (route === 'recording') this.state.recordingEnabled = enabled
    else this.state.shadowEnabled = enabled
  }

  private setRouteStatus(route: AudioRouteName, status: AudioRouteStatus): void {
    if (route === 'recording') this.state.recordingStatus = status
    else this.state.shadowStatus = status
  }

  private anyRouteEnabled(): boolean {
    return this.state.recordingEnabled || this.state.shadowEnabled
  }

  private replaceIntent(route: AudioRouteName, enabled: boolean): number {
    const intent = this.intent[route]
    intent.enabled = enabled
    intent.generation++
    this.setRouteEnabledFlag(route, enabled)
    return intent.generation
  }

  private ensureMeeting(): void {
    if (!this.state.meetingId) this.state.meetingId = this.deps.createMeetingId()
  }

  private finishMeetingIfIdle(): void {
    if (!this.anyRouteEnabled() && !this.state.captureActive) {
      this.state.meetingId = null
    }
  }

  private emit(): void {
    this.deps.onStateChanged?.(this.getState())
  }
}
