import { randomUUID } from 'crypto'
import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { join } from 'path'
import { AudioRouter } from './audio/audioRouter'
import { deleteRecordingDirectory, recoverInterruptedRecordings } from './audio/recordingRecovery'
import { RecordingRoute } from './audio/recordingRoute'
import type { MeetingAudioState } from './audio/types'
import { createLogger } from './logger'
import { checkPermissionsForRecording, requestMicrophoneAccess } from './permissions'
import { PostMeetingProcessor } from './postmeeting/postMeetingProcessor'
import { ArtifactPackService } from './postmeeting/artifactPackService'
import { RetentionService } from './privacy/retentionService'
import { BriefService } from './meeting/briefService'
import { MeetingStateStore } from './meeting/meetingStateStore'
import { LocalRagProvider } from './knowledge/localRagProvider'
import { ShadowSession } from './realtime/shadowSession'
import { CoachBoardStore } from './realtime/coachBoardStore'
import { getSetting } from './store'
import {
  setCaptureExitCallback,
  setProcessedAudioCallback,
  startCapture,
  stopCapture,
} from './systemAudioNative'
import { updateTrayRecordingState } from './trayManager'

const log = createLogger('AudioCore')

interface ToggleResult {
  success: boolean
  state: MeetingAudioState
  error?: string
}

/**
 * Main-process owner for the meeting audio lifecycle.
 *
 * This replaces Raven's capture-to-live-transcription coupling. Recording
 * and Shadow are independently revocable routes over one native capture;
 * neither Deepgram nor another provider is reachable from this path.
 */
export class AudioManager {
  private dashboardWindow: BrowserWindow | null = null
  private overlayWindow: BrowserWindow | null = null
  private readonly recordingRoute: RecordingRoute
  private readonly postMeetingProcessor: PostMeetingProcessor
  private readonly shadowSession: ShadowSession
  private readonly router: AudioRouter
  private readonly briefService: BriefService
  private readonly meetingStateStore: MeetingStateStore
  private readonly knowledgeProvider: LocalRagProvider
  private readonly coachBoardStore = new CoachBoardStore()

  constructor() {
    this.briefService = new BriefService()
    this.meetingStateStore = new MeetingStateStore(this.briefService.peek())
    this.knowledgeProvider = new LocalRagProvider({
      getModeId: () => this.briefService.peek().context.modeId,
    })
    this.postMeetingProcessor = new PostMeetingProcessor({
      getApiKey: () => getSetting('openaiApiKey'),
      onJobUpdated: (job) => {
        this.broadcast('meeting:postmeeting-job-updated', {
          meetingId: job.meetingId,
          state: job.state,
          attempts: job.attempts,
          hasTranscript: Boolean(job.transcriptPath),
          hasPack: Boolean(job.packPath),
          lastError: job.lastError,
        })
      },
    })
    this.recordingRoute = new RecordingRoute({
      onError: (error) => {
        log.error('Local recording write failed:', error)
        this.broadcastError('Enregistrement interrompu', 'L’écriture locale a échoué. Le Mode Shadow reste indépendant.')
        void this.router.setRecordingEnabled(false).catch((stopError) => {
          log.error('Failed to revoke recording after write error:', stopError)
        })
      },
      onFinalized: (finalization) => {
        this.broadcast('meeting:recording-finalized', {
          meetingId: finalization.meetingId,
          directory: finalization.directory,
          assets: finalization.assets,
          recovered: finalization.recovered,
        })
        this.postMeetingProcessor.enqueue(finalization)
      },
    })

    this.shadowSession = new ShadowSession({
      getApiKey: () => getSetting('openaiApiKey'),
      getBrief: () => this.briefService.peek(),
      knowledgeProvider: this.knowledgeProvider,
      meetingStateStore: this.meetingStateStore,
      onConnectionState: (connection, error) => {
        this.router.setShadowConnection(connection, error)
        this.broadcast('shadow:connection-state', { connection, ...(error ? { error } : {}) })
      },
      onGhostReplyDelta: (delta) => {
        this.broadcast('shadow:ghost-reply-delta', delta)
      },
      onCoachFrame: (frame) => {
        this.meetingStateStore.applyCoachFrame(frame)
        this.broadcast('shadow:coach-board', this.coachBoardStore.applyFrame(frame))
      },
      onMetric: (metric) => {
        this.broadcast('shadow:response-metric', metric)
      },
    })

    this.router = new AudioRouter({
      capture: { start: startCapture, stop: stopCapture },
      recording: this.recordingRoute,
      shadow: this.shadowSession,
      createMeetingId: randomUUID,
      now: Date.now,
      onStateChanged: (state) => this.broadcastState(state),
    })

    setProcessedAudioCallback((frame) => this.router.handleFrame(frame))
    setCaptureExitCallback((reason) => {
      const details = reason.stderrTail
        ? `Capture native arrêtée : ${reason.stderrTail.slice(-300)}`
        : 'La capture audio native s’est arrêtée de façon inattendue.'
      this.broadcastError('Capture audio interrompue', details)
      void this.router.handleCaptureExit('CAPTURE_DIED').catch((error) => {
        log.error('Failed to close routes after capture exit:', error)
      })
    })
    this.registerIpcHandlers()
  }

  setWindows(dashboard: BrowserWindow | null, overlay: BrowserWindow | null): void {
    this.dashboardWindow = dashboard
    this.overlayWindow = overlay
    this.broadcastState(this.router.getState())
  }

  getState(): MeetingAudioState {
    return this.router.getState()
  }

  getIsRecording(): boolean {
    return this.router.getState().recordingEnabled
  }

  async initialize(): Promise<void> {
    const brief = await this.briefService.get()
    this.meetingStateStore.reset(brief)
    const baseDirectory = this.recordingsDirectory()
    await this.postMeetingProcessor.resumePending(baseDirectory)
    const recovery = await recoverInterruptedRecordings(baseDirectory)
    for (const finalization of recovery.recovered) {
      this.postMeetingProcessor.enqueue(finalization)
    }
    if (recovery.errors.length > 0) {
      log.warn(`Could not recover ${recovery.errors.length} recording(s)`)
    }
  }

  async shutdown(): Promise<void> {
    await this.router.stopAll('APP_SHUTDOWN')
  }

  private registerIpcHandlers(): void {
    ipcMain.handle('meeting:get-audio-state', () => this.router.getState())

    ipcMain.handle('meeting:get-brief', () => this.briefService.get())
    ipcMain.handle('meeting:save-brief', async (_event, value: unknown) => {
      const brief = await this.briefService.save(value)
      if (!this.router.getState().captureActive) this.meetingStateStore.reset(brief)
      return brief
    })

    ipcMain.handle('meeting:get-coach-board', () => this.coachBoardStore.getSnapshot())
    ipcMain.handle('meeting:update-coach-card', (_event, value: unknown) => {
      if (!value || typeof value !== 'object') return this.coachBoardStore.getSnapshot()
      const action = value as { id?: unknown; pinned?: unknown; ignored?: unknown }
      if (typeof action.id !== 'string') return this.coachBoardStore.getSnapshot()
      let snapshot = this.coachBoardStore.getSnapshot()
      if (typeof action.pinned === 'boolean') snapshot = this.coachBoardStore.setPinned(action.id, action.pinned)
      if (typeof action.ignored === 'boolean') snapshot = this.coachBoardStore.setIgnored(action.id, action.ignored)
      this.broadcast('shadow:coach-board', snapshot)
      return snapshot
    })

    ipcMain.handle('meeting:set-recording-enabled', async (_event, enabled: unknown): Promise<ToggleResult> => {
      if (typeof enabled !== 'boolean') {
        return this.failure('L’état Enregistrer doit être un booléen.')
      }
      if (enabled) {
        const permissionError = await this.ensureMacPermissions()
        if (permissionError) return this.failure(permissionError)
      }
      return this.toggle(() => this.router.setRecordingEnabled(enabled), 'Enregistrer')
    })

    ipcMain.handle('meeting:set-shadow-enabled', async (_event, enabled: unknown): Promise<ToggleResult> => {
      if (typeof enabled !== 'boolean') {
        return this.failure('L’état Mode Shadow doit être un booléen.')
      }
      if (enabled) {
        const permissionError = await this.ensureMacPermissions()
        if (permissionError) return this.failure(permissionError)
      }
      return this.toggle(() => this.router.setShadowEnabled(enabled), 'Mode Shadow')
    })

    ipcMain.handle('meeting:end', async (): Promise<ToggleResult> => {
      const result = await this.toggle(() => this.router.stopAll('MEETING_ENDED'), 'Réunion')
      this.coachBoardStore.clear()
      this.broadcast('shadow:coach-board', this.coachBoardStore.getSnapshot())
      return result
    })

    ipcMain.handle('meeting:retry-transcription', async (_event, meetingId: unknown) => {
      if (typeof meetingId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(meetingId)) return null
      return this.postMeetingProcessor.retry(join(this.recordingsDirectory(), meetingId))
    })

    ipcMain.handle('meeting:list-postmeeting-packs', () => this.retention().list())

    ipcMain.handle('meeting:get-postmeeting-pack', (_event, meetingId: unknown) => {
      if (typeof meetingId !== 'string') return null
      return this.retention().read(meetingId)
    })

    ipcMain.handle('meeting:export-postmeeting-pack', async (_event, meetingId: unknown) => {
      if (typeof meetingId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(meetingId)) return null
      const selection = await dialog.showOpenDialog(this.dashboardWindow ?? undefined, {
        title: 'Exporter le compte-rendu Raven',
        properties: ['openDirectory', 'createDirectory'],
      })
      if (selection.canceled || !selection.filePaths[0]) return null
      return this.retention().export(meetingId, selection.filePaths[0])
    })

    ipcMain.handle('meeting:delete-postmeeting-pack', (_event, value: unknown) => {
      if (!value || typeof value !== 'object') return false
      const request = value as { meetingId?: unknown; confirmed?: unknown }
      if (typeof request.meetingId !== 'string' || request.confirmed !== true) return false
      return this.retention().delete(request.meetingId, true)
    })

    ipcMain.handle('meeting:delete-recording', (_event, meetingId: unknown) => {
      if (typeof meetingId !== 'string') return false
      return deleteRecordingDirectory(this.recordingsDirectory(), meetingId)
    })
  }

  private async toggle(
    operation: () => Promise<MeetingAudioState>,
    label: string,
  ): Promise<ToggleResult> {
    try {
      const state = await operation()
      return { success: true, state }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      log.warn(`${label} transition failed:`, message)
      this.broadcastError(`${label} indisponible`, message)
      return this.failure(message)
    }
  }

  private failure(error: string): ToggleResult {
    return { success: false, error, state: this.router.getState() }
  }

  private async ensureMacPermissions(): Promise<string | null> {
    if (process.platform !== 'darwin') return null
    const permissions = checkPermissionsForRecording()
    if (permissions.ok) return null

    if (permissions.missing.includes('microphone')) {
      const granted = await requestMicrophoneAccess()
      if (!granted) {
        return 'L’accès au microphone est requis. Autorise-le dans Réglages Système → Confidentialité et sécurité → Microphone.'
      }
    }
    if (permissions.missing.includes('screen')) {
      return 'La capture audio système requiert l’autorisation Enregistrement de l’écran. Accorde-la puis relance l’application.'
    }
    return null
  }

  private broadcastState(state: MeetingAudioState): void {
    updateTrayRecordingState(state.recordingEnabled)
    this.broadcast('meeting:audio-state-changed', state)
  }

  private broadcast(channel: string, payload: unknown): void {
    for (const window of [this.dashboardWindow, this.overlayWindow]) {
      try {
        if (window && !window.isDestroyed()) window.webContents.send(channel, payload)
      } catch (error) {
        log.debug(`Could not broadcast ${channel}:`, error)
      }
    }
  }

  private broadcastError(title: string, body: string): void {
    this.broadcast('overlay:notification', {
      id: `audio-${Date.now()}`,
      title,
      body,
      type: 'error',
      autoDismissMs: 8000,
    })
  }

  private recordingsDirectory(): string {
    return join(app.getPath('userData'), 'recordings')
  }

  private retention(): RetentionService {
    return new RetentionService(this.recordingsDirectory(), new ArtifactPackService())
  }
}
