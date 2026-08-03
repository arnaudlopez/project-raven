import { randomUUID } from 'crypto'
import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { join } from 'path'
import { writeFile } from 'fs/promises'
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
import { normalizeMeetingBrief } from './meeting/briefService'
import { ShadowProfileService, normalizeShadowProfile } from './meeting/shadowProfileService'
import { ShadowRunService } from './meeting/shadowRunService'
import { BriefComposer } from './meeting/briefComposer'
import { MeetingStateStore } from './meeting/meetingStateStore'
import { LocalRagProvider } from './knowledge/localRagProvider'
import { ShadowSession } from './realtime/shadowSession'
import { CoachBoardStore } from './realtime/coachBoardStore'
import { getSetting } from './store'
import { databaseService } from './services/database'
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
  private readonly shadowProfileService: ShadowProfileService
  private readonly shadowRunService: ShadowRunService
  private readonly meetingStateStore: MeetingStateStore
  private readonly knowledgeProvider: LocalRagProvider
  private readonly coachBoardStore = new CoachBoardStore()
  private activeMeetingSessionId: string | null = null
  private activeMeetingStartedAt: number | null = null

  constructor() {
    this.briefService = new BriefService()
    this.shadowProfileService = new ShadowProfileService()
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
      getProfile: () => this.shadowProfileService.peek(),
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
        this.shadowRunService.applyCoachFrame(frame)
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

    this.shadowRunService = new ShadowRunService({
      startShadow: async () => { await this.router.setShadowEnabled(true) },
      stopShadow: async () => { await this.router.setShadowEnabled(false) },
      updateRealtimeInstructions: (brief, profile) => this.shadowSession.updateConfiguration(brief, profile),
      getNextGeneration: () => this.shadowSession.getNextGeneration(),
      onStateChanged: (snapshot) => this.broadcast('shadow:run-state', snapshot),
      onHistoryDegraded: (message) => this.broadcast('shadow:history-degraded', { message }),
    })

    setProcessedAudioCallback((frame) => this.router.handleFrame(frame))
    setCaptureExitCallback((reason) => {
      const details = reason.stderrTail
        ? `Capture native arrêtée : ${reason.stderrTail.slice(-300)}`
        : 'La capture audio native s’est arrêtée de façon inattendue.'
      this.broadcastError('Capture audio interrompue', details)
      void this.router.handleCaptureExit('CAPTURE_DIED').catch((error) => {
        log.error('Failed to close routes after capture exit:', error)
      }).finally(() => {
        try { this.shadowRunService.interrupt() } catch (error) { log.warn('Could not mark Shadow run interrupted:', error) }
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
    await this.shadowProfileService.get()
    let recoveredRuns = 0
    try {
      recoveredRuns = this.shadowRunService.initialize()
    } catch (error) {
      log.warn('Shadow run recovery unavailable before database initialization:', error)
    }
    if (recoveredRuns > 0) log.warn(`Recovered ${recoveredRuns} interrupted Shadow run(s)`)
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
    await this.shadowRunService.end()
    await this.router.stopAll('APP_SHUTDOWN')
    this.endMeetingSession()
  }

  private registerIpcHandlers(): void {
    ipcMain.handle('meeting:get-audio-state', () => this.router.getState())

    ipcMain.handle('meeting:get-brief', () => this.briefService.get())
    ipcMain.handle('meeting:save-brief', async (_event, value: unknown) => {
      const brief = await this.briefService.save(value)
      if (!this.router.getState().captureActive) this.meetingStateStore.reset(brief)
      return brief
    })
    ipcMain.handle('shadow:get-preparation', async () => ({
      brief: await this.briefService.get(),
      profile: await this.shadowProfileService.get(),
      retainCoachHistory: true,
    }))
    ipcMain.handle('shadow:request-preparation', () => {
      if (this.dashboardWindow && !this.dashboardWindow.isDestroyed()) {
        this.dashboardWindow.show()
        this.dashboardWindow.focus()
      }
      this.broadcast('shadow:open-preparation', true)
      return true
    })
    ipcMain.handle('shadow:get-run-state', () => this.shadowRunService.getSnapshot())
    ipcMain.handle('shadow:compose-brief', async (_event, value: unknown) => {
      if (!value || typeof value !== 'object') throw new Error('Configuration Shadow invalide.')
      const input = value as { brief?: unknown; profile?: unknown }
      const now = new Date().toISOString()
      const brief = normalizeMeetingBrief(input.brief, now)
      const profile = normalizeShadowProfile(input.profile, now)
      return new BriefComposer(this.knowledgeProvider).compose(brief, profile)
    })
    ipcMain.handle('shadow:save-default', async (_event, value: unknown) => {
      if (!value || typeof value !== 'object') throw new Error('Configuration Shadow invalide.')
      const input = value as { brief?: unknown; profile?: unknown; retainCoachHistory?: unknown }
      const now = new Date().toISOString()
      const brief = await this.briefService.save(normalizeMeetingBrief(input.brief, now))
      const profile = await this.shadowProfileService.save(normalizeShadowProfile(input.profile, now))
      try { databaseService.saveShadowProfile(profile) } catch (error) { log.warn('Could not index default Shadow profile:', error) }
      if (!this.router.getState().captureActive) this.meetingStateStore.reset(brief)
      return { brief, profile, retainCoachHistory: input.retainCoachHistory !== false }
    })
    ipcMain.handle('shadow:start', async (_event, value: unknown): Promise<ToggleResult> => {
      if (!value || typeof value !== 'object') return this.failure('Configuration Shadow invalide.')
      const input = value as { brief?: unknown; profile?: unknown; retainCoachHistory?: unknown }
      const permissionError = await this.ensureMacPermissions()
      if (permissionError) return this.failure(permissionError)
      const now = new Date().toISOString()
      const brief = normalizeMeetingBrief(input.brief, now)
      const profile = normalizeShadowProfile(input.profile, now)
      const retainCoachHistory = input.retainCoachHistory !== false
      const sessionId = this.ensureMeetingSession(brief.context.modeId, brief.objective)
      try {
        await this.briefService.save(brief)
        await this.shadowProfileService.save(profile)
        await this.shadowRunService.start({
          meetingSessionId: sessionId,
          recordingEnabledAtStart: this.router.getState().recordingEnabled,
          retainCoachHistory,
          brief: this.briefService.peek(),
          profile: this.shadowProfileService.peek(),
        })
        this.meetingStateStore.reset(this.briefService.peek())
        await this.showOverlayAfterStart()
        return { success: true, state: this.router.getState() }
      } catch (error) {
        if (!this.router.getState().recordingEnabled) this.endMeetingSession()
        return this.failure(error instanceof Error ? error.message : String(error))
      }
    })
    ipcMain.handle('shadow:update-config', async (_event, value: unknown) => {
      if (!value || typeof value !== 'object') throw new Error('Configuration Shadow invalide.')
      const input = value as { brief?: unknown; profile?: unknown }
      const now = new Date().toISOString()
      const brief = normalizeMeetingBrief(input.brief, now)
      const profile = normalizeShadowProfile(input.profile, now)
      const snapshot = await this.shadowRunService.updateConfiguration({ brief, profile })
      await this.briefService.save(brief)
      await this.shadowProfileService.save(profile)
      this.meetingStateStore.updateBrief(this.briefService.peek())
      return snapshot
    })
    ipcMain.handle('shadow:end', async (): Promise<ToggleResult> => {
      try {
        await this.shadowRunService.end()
        this.coachBoardStore.clear()
        this.broadcast('shadow:coach-board', this.coachBoardStore.getSnapshot())
        if (!this.router.getState().recordingEnabled) this.endMeetingSession()
        return { success: true, state: this.router.getState() }
      } catch (error) {
        return this.failure(error instanceof Error ? error.message : String(error))
      }
    })
    ipcMain.handle('shadow:get-history', (_event, sessionId: unknown) => {
      if (typeof sessionId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(sessionId)) return null
      return databaseService.getShadowHistoryForSession(sessionId)
    })
    ipcMain.handle('shadow:export-history', async (_event, sessionId: unknown) => {
      if (typeof sessionId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(sessionId)) return null
      const history = databaseService.getShadowHistoryForSession(sessionId)
      if (!history) return null
      const selection = await dialog.showSaveDialog(this.dashboardWindow ?? undefined, {
        title: 'Exporter l’historique Shadow',
        defaultPath: `shadow-${sessionId}.json`,
        filters: [{ name: 'JSON', extensions: ['json'] }],
      })
      if (selection.canceled || !selection.filePath) return null
      await writeFile(selection.filePath, `${JSON.stringify(history, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
      return selection.filePath
    })
    ipcMain.handle('shadow:delete-history', (_event, value: unknown) => {
      if (!value || typeof value !== 'object') return false
      const input = value as { sessionId?: unknown; confirmed?: unknown }
      if (typeof input.sessionId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(input.sessionId) || input.confirmed !== true) return false
      if (this.shadowRunService.getSnapshot().run?.meetingSessionId === input.sessionId && this.router.getState().shadowEnabled) return false
      return databaseService.deleteShadowHistoryForSession(input.sessionId) > 0
    })

    ipcMain.handle('meeting:get-coach-board', () => this.coachBoardStore.getSnapshot())
    ipcMain.handle('meeting:update-coach-card', (_event, value: unknown) => {
      if (!value || typeof value !== 'object') return this.coachBoardStore.getSnapshot()
      const action = value as { id?: unknown; pinned?: unknown; ignored?: unknown }
      if (typeof action.id !== 'string') return this.coachBoardStore.getSnapshot()
      let snapshot = this.coachBoardStore.getSnapshot()
      if (typeof action.pinned === 'boolean') snapshot = this.coachBoardStore.setPinned(action.id, action.pinned)
      if (typeof action.ignored === 'boolean') snapshot = this.coachBoardStore.setIgnored(action.id, action.ignored)
      const card = snapshot.cards.find((candidate) => candidate.id === action.id)
      if (card && typeof action.pinned === 'boolean') this.shadowRunService.recordUserAction(card, action.pinned ? 'PINNED' : 'UNPINNED')
      if (card && action.ignored === true) this.shadowRunService.recordUserAction(card, 'IGNORED')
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
      if (enabled) {
        const brief = this.briefService.peek()
        this.ensureMeetingSession(brief.context.modeId, brief.objective)
      }
      const result = await this.toggle(() => this.router.setRecordingEnabled(enabled), 'Enregistrer')
      if (result.success && !enabled && !this.router.getState().shadowEnabled) this.endMeetingSession()
      return result
    })

    ipcMain.handle('meeting:set-shadow-enabled', async (_event, enabled: unknown): Promise<ToggleResult> => {
      if (typeof enabled !== 'boolean') {
        return this.failure('L’état Mode Shadow doit être un booléen.')
      }
      if (enabled) return this.failure('Prépare et confirme la session Shadow avant de l’activer.')
      return this.toggle(() => this.shadowRunService.end().then(() => undefined), 'Mode Shadow')
    })

    ipcMain.handle('meeting:end', async (): Promise<ToggleResult> => {
      try { await this.shadowRunService.end() } catch (error) { log.warn('Shadow run did not close cleanly:', error) }
      const result = await this.toggle(() => this.router.stopAll('MEETING_ENDED'), 'Réunion')
      this.coachBoardStore.clear()
      this.broadcast('shadow:coach-board', this.coachBoardStore.getSnapshot())
      this.endMeetingSession()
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

  private showOverlayAfterStart(): void {
    if (!this.overlayWindow || this.overlayWindow.isDestroyed()) return
    try {
      this.overlayWindow.showInactive()
    } catch (error) {
      log.warn('Shadow started but overlay could not be shown:', error)
    }
  }

  private ensureMeetingSession(modeId: string | null, requestedTitle: string): string {
    if (this.activeMeetingSessionId) return this.activeMeetingSessionId
    const now = Date.now()
    const id = randomUUID()
    const title = requestedTitle.trim().slice(0, 200) || 'Untitled Session'
    try {
      databaseService.createSession({
        id,
        title,
        transcript: [],
        aiResponses: [],
        summary: null,
        insightsJson: null,
        modeId,
        durationSeconds: 0,
        startedAt: now,
        endedAt: null,
      })
      this.broadcast('sessions:list-updated')
      this.broadcast('session:updated', { id, title, startedAt: now })
    } catch (error) {
      // Unit-level audio tests intentionally construct AudioManager before
      // the app database. Production initializes SQLite before user input.
      log.warn('Meeting session journal unavailable:', error)
    }
    this.activeMeetingSessionId = id
    this.activeMeetingStartedAt = now
    return id
  }

  private endMeetingSession(): void {
    if (!this.activeMeetingSessionId || !this.activeMeetingStartedAt) return
    const id = this.activeMeetingSessionId
    const endedAt = Date.now()
    try {
      databaseService.updateSession(id, {
        endedAt,
        durationSeconds: Math.max(0, Math.round((endedAt - this.activeMeetingStartedAt) / 1_000)),
      })
      this.broadcast('sessions:list-updated')
      this.broadcast('session:updated', null)
    } catch (error) {
      log.warn('Could not finalize meeting session journal:', error)
    }
    this.activeMeetingSessionId = null
    this.activeMeetingStartedAt = null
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
