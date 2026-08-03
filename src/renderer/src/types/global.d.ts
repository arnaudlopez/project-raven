interface TranscriptEntry {
  id: string;
  source: 'mic' | 'system';
  text: string;
  timestamp: number;
  isFinal: boolean;
  speakerName?: string | null;
}

interface AIResponse {
  id: string;
  action: string;
  userMessage: string;
  response: string;
  timestamp: number;
}

// Mode Types

export interface NotesSection {
  id: string;
  title: string;
  instructions: string;
}

export interface Mode {
  id: string;
  name: string;
  systemPrompt: string;
  icon: string;
  color: string;
  isDefault: boolean;
  isBuiltin: boolean;
  notesTemplate: NotesSection[] | null;
  createdAt: number;
  updatedAt: number;
}

interface Session {
  id: string;
  title: string;
  transcript: TranscriptEntry[];
  aiResponses: AIResponse[];
  summary: string | null;
  modeId: string | null;
  durationSeconds: number;
  startedAt: number;
  endedAt: number | null;
  createdAt: number;
}

interface SessionMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

interface ApiKeyStatus {
  openai: boolean;
  deepgram: boolean;
  anthropic: boolean;
  secureStorageAvailable: boolean;
}

interface MeetingAudioState {
  recordingEnabled: boolean;
  shadowEnabled: boolean;
  captureActive: boolean;
  meetingId: string | null;
  recordingStatus: 'off' | 'starting' | 'on' | 'stopping' | 'error';
  shadowStatus: 'off' | 'starting' | 'on' | 'stopping' | 'error';
  shadowConnection: 'idle' | 'connecting' | 'connected' | 'suspended' | 'error';
  lastError?: string;
}

interface MeetingToggleResult {
  success: boolean;
  state: MeetingAudioState;
  error?: string;
}

export interface PostMeetingPackSummary {
  meetingId: string;
  state: 'queued' | 'transcribing' | 'generating_artifacts' | 'completed' | 'waiting_for_key' | 'retryable_error';
  createdAt: number;
  updatedAt: number;
  attempts: number;
  title: string | null;
  hasTranscript: boolean;
  hasPack: boolean;
  lastError: string | null;
}

export interface PostMeetingPackView extends PostMeetingPackSummary {
  transcript: null | {
    meetingId: string;
    segments: Array<{ source: 'mic' | 'system'; startMs: number; endMs: number; text: string; languages: string[] }>;
    text: string;
  };
  artifacts: null | {
    title: string;
    summary: string;
    keyPoints: string[];
    decisions: Array<{ id: string; text: string; sourceSegmentIndexes: number[] }>;
    actions: Array<{ id: string; text: string; owner: string | null; dueDate: string | null; status: 'open'; sourceSegmentIndexes: number[] }>;
  };
  manifest: null | {
    privacy: {
      retention: 'until_manual_deletion';
      coachFramesPersisted: false;
      remoteProcessing: 'openai_only';
    };
  };
}

interface ShadowGhostDelta {
  responseId: string;
  generation: number;
  delta: string;
  text: string;
}

export interface MeetingBrief {
  version: 2;
  id: string;
  revision: number;
  narrative: string;
  objective: string;
  successDefinition: string;
  expectedOutcomes: string[];
  identity: {
    role: string;
    authority: string;
    interests: string[];
    constraints: string[];
    tone: string;
    forbiddenCommitments: string[];
  };
  agenda: Array<{ id: string; title: string; expectedDecision: string; status: 'pending' | 'active' | 'done' | 'skipped'; timeBudgetMinutes?: number }>;
  participants: Array<{ id: string; name: string; role: string; interests: string[] }>;
  questions: { required: string[]; preferred: string[]; forbidden: string[]; sensitive: string[] };
  context: { modeId: string | null; vocabulary: string[]; notes: string };
  display: { density: 'compact' | 'balanced' | 'detailed'; enabledCardTypes: ShadowCoachCardType[]; retentionSeconds: number };
  updatedAt: string;
}

export type ShadowCoachCardType = 'SAY_NOW' | 'ANSWER' | 'ASK' | 'STEER' | 'WATCH' | 'CONTEXT' | 'NEXT';

export interface ShadowCardPolicy {
  id: string;
  type: ShadowCoachCardType;
  label: string;
  enabled: boolean;
  objective: string;
  trigger: string;
  instructions: string;
  priority: number;
  maxActive: number;
  example: string;
}

export interface ShadowProfile {
  version: 1;
  id: string;
  revision: number;
  name: string;
  mission: string;
  style: string;
  watchFor: string[];
  forbiddenBehaviors: string[];
  cardPolicies: ShadowCardPolicy[];
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ShadowPreparation {
  brief: MeetingBrief;
  profile: ShadowProfile;
  retainCoachHistory: boolean;
}

export interface ShadowBriefProposal {
  field: 'context.notes' | 'profile.watchFor';
  value: string | string[];
  sources: Array<{ provider: string; fileName: string }>;
  confidence: number;
  generatedAt: string;
}

export interface ShadowRunState {
  run: null | {
    id: string;
    meetingSessionId: string;
    status: 'STARTING' | 'RUNNING' | 'ENDING' | 'ENDED' | 'ERROR' | 'INTERRUPTED';
    recordingEnabledAtStart: boolean;
    retainCoachHistory: boolean;
    startedAt: number;
    endedAt: number | null;
    interruptedAt: number | null;
  };
  activeRevision: number;
  brief: MeetingBrief | null;
  profile: ShadowProfile | null;
}

export interface ShadowHistory {
  runs: Array<NonNullable<ShadowRunState['run']>>;
  revisions: Array<{
    id: string;
    runId: string;
    revision: number;
    source: 'DEFAULT' | 'MANUAL' | 'PREVIOUS' | 'RAG' | 'LIVE_UPDATE';
    briefSnapshot: MeetingBrief;
    profileSnapshot: ShadowProfile;
    status: 'CANDIDATE' | 'ACTIVE' | 'REJECTED';
    createdAt: number;
    effectiveFromGeneration: number | null;
  }>;
  events: Array<{
    id: string;
    runId: string;
    configRevision: number;
    turnId: string;
    generation: number;
    cardId: string;
    cardType: ShadowCoachCardType;
    eventType: 'CREATED' | 'UPDATED' | 'RESOLVED' | 'REMOVED' | 'EXPIRED' | 'PINNED' | 'UNPINNED' | 'IGNORED';
    text: string;
    rationale: string;
    evidence: string[];
    priority: number;
    confidence: number;
    generatedAt: number;
    displayedAt: number | null;
    userActionAt: number | null;
  }>;
}

export interface ShadowCoachCard {
  id: string;
  type: ShadowCoachCardType;
  title: string;
  body: string;
  rationale: string;
  priority: number;
  confidence: number;
  status: 'active' | 'resolved' | 'removed';
  expiresAt: string;
  pinned?: boolean;
  ignored?: boolean;
}

export interface ShadowCoachBoard {
  generation: number;
  turnId: string | null;
  topic: string;
  cards: ShadowCoachCard[];
}

declare global {
  interface Window {
    raven: {
      storeGetAll: () => Promise<Record<string, unknown>>;
      storeGet: (key: string) => Promise<unknown>;
      storeSet: (key: string, value: unknown) => Promise<boolean>;
      storeSaveMany: (settings: Record<string, unknown>) => Promise<boolean>;
      apiKeysSave: (deepgramKey: string, anthropicKey: string, openaiKey?: string) => Promise<boolean>;
      apiKeyStatus: () => Promise<ApiKeyStatus>;
      openAIApiKeySave: (openaiKey: string) => Promise<ApiKeyStatus>;
      apiKeysHas: () => Promise<boolean>;
      apiKeysClear: () => Promise<boolean>;
      planIsFree: () => Promise<boolean>;
      planIsPro: () => Promise<boolean>;
      resetAll: () => Promise<boolean>;
      // Auth (pro mode)
      authIsBackendConfigured: () => Promise<boolean>;
      authIsAuthenticated: () => Promise<boolean>;
      authGetCurrentUser: () => Promise<{
        id: string;
        email: string;
        name: string | null;
        avatarUrl: string | null;
        plan: 'FREE' | 'PRO';
        subscriptionStatus: string;
        onboardedAt: string | null;
      } | null>;
      authStartBrowserLogin: () => Promise<{ success: boolean; user?: { id: string; email: string; name: string | null }; error?: string }>;
      authCancelBrowserLogin: () => Promise<{ success: boolean }>;
      authLogin: (email: string, password: string) => Promise<{ success: boolean; user?: { id: string; email: string; name: string | null }; error?: string }>;
      authSignup: (email: string, password: string, name: string) => Promise<{ success: boolean; user?: { id: string; email: string; name: string | null }; error?: string }>;
      authStartGoogleLogin: () => Promise<{ success: boolean; user?: { id: string; email: string; name: string | null }; error?: string }>;
      authStartAppleLogin: () => Promise<{ success: boolean; user?: { id: string; email: string; name: string | null }; error?: string }>;
      authLogout: () => Promise<{ success: boolean }>;
      authDeleteAccount: () => Promise<{ success: boolean; error?: string }>;
      authExportData: () => Promise<{ success: boolean; path?: string; cancelled?: boolean; error?: string }>;
      onAuthLoginCompleted: (callback: (data: { success: boolean; user?: unknown }) => void) => () => void;
      onAuthSessionExpired: (callback: (data: { reason: string }) => void) => () => void;
      onSubscriptionMayChange?: (callback: (event: unknown) => void) => void;
      offSubscriptionMayChange?: (callback: (event: unknown) => void) => void;
      authFetchProfile: () => Promise<{ success: boolean; user?: { id: string; email: string; name: string | null; onboardedAt?: string | null }; error?: string }>;
      authUpdateProfile: (updates: { name?: string; avatarUrl?: string; preferences?: Record<string, unknown> }) => Promise<{ success: boolean; user?: { id: string; email: string; name: string | null; avatarUrl: string | null; preferences?: Record<string, unknown> }; error?: string }>;
      authMarkOnboarded: () => Promise<{ success: boolean; onboardedAt?: string | null; error?: string }>;
      authGetSubscription: () => Promise<{ plan: string; status: string; currentPeriodEnd: string | null }>;
      authGetManagedKeys: () => Promise<{ deepgram: string; plan: string } | null>;
      authOpenCheckout: (plan: 'PRO', interval?: 'monthly' | 'yearly') => Promise<{ success: boolean; error?: string }>;
      authOpenBillingPortal: () => Promise<{ success: boolean; error?: string }>;
      proxyGetUsage: () => Promise<{
        plan: string;
        used: number;
        limit: number | null;
        remaining: number | null;
        sessionsUsed: number;
        sessionLimit: number | null;
        sessionMaxSeconds: number | null;
        resetAt: string | null;
      }>;
      proxyCheckSession: () => Promise<{ allowed: boolean; plan: string; sessionMaxSeconds: number | null; sessionsUsed: number; sessionLimit: number | null; resetAt: string | null }>;
      onSessionLimit: (callback: (data: { type: string }) => void) => () => void;
      proxyAnalyzeSession: (params: { transcript: string; features: string[]; sessionId?: string }) => Promise<{
        sessionId?: string;
        summary?: string;
        actionItems?: string;
        topics?: string;
        sentiment?: string;
        keyPhrases?: string;
        error?: string;
      } | null>;
      validateApiKeys: (deepgramKey: string, anthropicKey: string) => Promise<{ valid: boolean; error?: string }>;
      validateKeys: (deepgramKey: string, aiProvider: 'anthropic' | 'openai', aiKey: string) => Promise<{ valid: boolean; error?: string; deepgramError?: string; aiError?: string }>;
      openExternal: (url: string) => Promise<boolean>;
      quitApp: () => Promise<void>;
      relaunchApp: () => Promise<void>;
      getAppVersion: () => Promise<string>;
      updateCheck: () => Promise<{ success: boolean; error?: string; skipped?: string }>;
      updateDownload: () => Promise<{ success: boolean; error?: string }>;
      updateInstall: () => Promise<{ success: boolean }>;
      updateGetState: () => Promise<{ status: string; version?: string; error?: string; progress?: number }>;
      onUpdateStateChanged: (callback: (state: { status: string; version?: string; error?: string; progress?: number }) => void) => () => void;
      recallIsAvailable: () => Promise<boolean>;
      recallGetState: () => Promise<{ isRecording: boolean; windowId: number | null; sdkReady: boolean }>;
      recallGetDetectedMeetings: () => Promise<Array<{ windowId: number; platform: string | null; title: string | null; detectedAt: number }>>;
      recallStartMeetingRecording: (windowId: number) => Promise<{ success: boolean; error?: string; fallback?: boolean }>;
      recallStartAdhocRecording: () => Promise<{ success: boolean; error?: string; fallback?: boolean }>;
      recallStopRecording: () => Promise<{ success: boolean }>;
      profileSelectPicture: () => Promise<string | null>;
      profileSelectPictureRaw: () => Promise<string | null>;
      profileSavePictureData: (dataUrl: string) => Promise<string | null>;
      profileGetPictureData: (filePath: string) => Promise<string | null>;
      profileRemovePicture: () => Promise<boolean>;
      windowToggleOverlay: () => Promise<boolean>;
      windowShowOverlay: () => Promise<boolean>;
      windowAutoSizeOverlay: (mode: 'compact' | 'expanded') => Promise<boolean>;
      windowMoveOverlay: (direction: 'up' | 'down' | 'left' | 'right') => Promise<boolean>;
      windowSetIgnoreMouseEvents: (ignore: boolean) => Promise<boolean>;
      windowSetOverlayFocusable: (focusable: boolean) => Promise<boolean>;
      windowShowDashboard: () => Promise<boolean>;
      windowResize: (width: number, height: number) => Promise<boolean>;
      windowGetOverlayBounds: () => Promise<{ x: number; y: number; width: number; height: number } | null>;
      windowGetCursorPoint: () => Promise<{ x: number; y: number }>;
      windowSetOverlayBounds: (bounds: { x: number; y: number; width: number; height: number }) => Promise<boolean>;
      windowHideOverlay: () => Promise<boolean>;
      windowHide: () => Promise<boolean>;
      windowSetStealth: (enabled: boolean) => Promise<boolean>;
      windowGetType: () => Promise<'dashboard' | 'overlay' | 'unknown'>;
      desktopGetSources: () => Promise<Array<{ id: string; name: string; displayId: string }>>;
      systemAudioIsAvailable: () => Promise<boolean>;
      systemAudioHasPermission: () => Promise<boolean>;
      systemAudioRequestPermission: () => Promise<boolean>;
      sessions: {
        create: (session: Omit<Session, 'createdAt'>) => Promise<Session>;
        update: (id: string, updates: Partial<Session>) => Promise<boolean>;
        get: (id: string) => Promise<Session | null>;
        getAll: () => Promise<Session[]>;
        search: (query: string) => Promise<Session[]>;
        getMessages: (sessionId: string) => Promise<SessionMessage[]>;
        addMessage: (sessionId: string, role: 'user' | 'assistant', content: string) => Promise<SessionMessage>;
        delete: (id: string) => Promise<boolean>;
        regenerateSummary: (id: string) => Promise<boolean>;
        updateTitle: (id: string, title: string) => Promise<boolean>;
        getInProgress: () => Promise<Session | null>;
        getActive: () => Promise<Session | null>;
        hasActive: () => Promise<boolean>;
        regenerateTitle: (id: string) => Promise<string>;
        onListUpdated: (callback: () => void) => () => void;
        onSessionUpdated: (callback: (session: { id: string; title: string; startedAt: number } | null) => void) => () => void;
      };
      modes: {
        getAll: () => Promise<Mode[]>;
        get: (id: string) => Promise<Mode | null>;
        create: (mode: Omit<Mode, 'id' | 'createdAt' | 'updatedAt'>) => Promise<Mode>;
        update: (id: string, updates: Partial<Omit<Mode, 'id' | 'isBuiltin' | 'createdAt'>>) => Promise<Mode | null>;
        delete: (id: string) => Promise<{ success: boolean; error?: string }>;
        duplicate: (id: string, newName: string) => Promise<Mode | null>;
        getActive: () => Promise<Mode | null>;
        setActive: (id: string) => Promise<boolean>;
        onListUpdated: (callback: () => void) => () => void;
      };
      prompts: {
        fetchModeTemplate: (key: string) => Promise<string | null>;
      };
      context: {
        selectFile: () => Promise<{ filePath: string; fileName: string; fileSize: number } | null>;
        uploadFile: (modeId: string, filePath: string, fileName: string, fileSize: number) => Promise<{
          success: boolean;
          file?: { id: string; modeId: string; fileName: string; fileSize: number; fileType: string; chunkCount: number; createdAt: number };
          error?: string;
        }>;
        getFiles: (modeId: string) => Promise<Array<{ id: string; modeId: string; fileName: string; fileSize: number; fileType: string; chunkCount: number; createdAt: number }>>;
        deleteFile: (modeId: string, fileId: string) => Promise<boolean>;
        onUploadProgress: (callback: (data: { stage: string; current: number; total: number }) => void) => () => void;
      };
      audioStartRecording: (deviceId?: string) => Promise<{ success: boolean }>;
      audioStopRecording: () => Promise<{ success: boolean; duration: number }>;
      audioGetState: () => Promise<{ isRecording: boolean; duration: number }>;
      onRecordingStateChanged: (callback: (state: { isRecording: boolean; endedSessionId?: string | null }) => void) => () => void;
      meetingGetAudioState: () => Promise<MeetingAudioState>;
      meetingGetBrief: () => Promise<MeetingBrief>;
      meetingSaveBrief: (brief: MeetingBrief) => Promise<MeetingBrief>;
      shadowGetPreparation: () => Promise<ShadowPreparation>;
      shadowRequestPreparation: () => Promise<boolean>;
      shadowGetRunState: () => Promise<ShadowRunState>;
      shadowComposeBrief: (configuration: Pick<ShadowPreparation, 'brief' | 'profile'>) => Promise<{ brief: MeetingBrief; profile: ShadowProfile; proposals: ShadowBriefProposal[] }>;
      shadowSaveDefault: (configuration: ShadowPreparation) => Promise<ShadowPreparation>;
      shadowStart: (configuration: ShadowPreparation) => Promise<MeetingToggleResult>;
      shadowUpdateConfig: (configuration: Pick<ShadowPreparation, 'brief' | 'profile'>) => Promise<ShadowRunState>;
      shadowEnd: () => Promise<MeetingToggleResult>;
      shadowGetHistory: (sessionId: string) => Promise<ShadowHistory | null>;
      shadowExportHistory: (sessionId: string) => Promise<string | null>;
      shadowDeleteHistory: (sessionId: string, confirmed: boolean) => Promise<boolean>;
      meetingGetCoachBoard: () => Promise<ShadowCoachBoard>;
      meetingUpdateCoachCard: (action: { id: string; pinned?: boolean; ignored?: boolean }) => Promise<ShadowCoachBoard>;
      meetingSetRecordingEnabled: (enabled: boolean) => Promise<MeetingToggleResult>;
      meetingSetShadowEnabled: (enabled: boolean) => Promise<MeetingToggleResult>;
      meetingEnd: () => Promise<MeetingToggleResult>;
      meetingListPostMeetingPacks: () => Promise<PostMeetingPackSummary[]>;
      meetingGetPostMeetingPack: (meetingId: string) => Promise<PostMeetingPackView | null>;
      meetingExportPostMeetingPack: (meetingId: string) => Promise<string | null>;
      meetingDeletePostMeetingPack: (meetingId: string, confirmed: boolean) => Promise<boolean>;
      onPostMeetingJobUpdated: (callback: (job: PostMeetingPackSummary) => void) => () => void;
      onMeetingAudioStateChanged: (callback: (state: MeetingAudioState) => void) => () => void;
      onShadowConnectionState: (callback: (state: Pick<MeetingAudioState, 'shadowConnection'> & { error?: string }) => void) => () => void;
      onShadowGhostReplyDelta: (callback: (delta: ShadowGhostDelta) => void) => () => void;
      onShadowCoachBoard: (callback: (board: ShadowCoachBoard) => void) => () => void;
      onShadowRunState: (callback: (state: ShadowRunState) => void) => () => void;
      onShadowPreparationRequested: (callback: () => void) => () => void;
      onShadowHistoryDegraded: (callback: (state: { message: string }) => void) => () => void;
      onTranscriptUpdate: (callback: (data: {
        text: string;
        isFinal: boolean;
        fullTranscript: string;
        speaker?: number;
        entries?: Array<{
          id: string;
          source: 'mic' | 'system';
          text: string;
          speaker: 'you' | 'them';
          timestamp: number;
          isFinal: boolean;
        }>;
        interims?: { mic: string; system: string };
      }) => void) => () => void;
      onTranscriptionStatus: (callback: (data: { status: string }) => void) => () => void;
      onTranscriptionConnectionState: (callback: (data: {
        phase: 'idle' | 'connecting' | 'retrying' | 'connected' | 'failed';
        provider?: 'recall' | 'assemblyai' | 'deepgram' | null;
        retryCount?: number;
        maxRetries?: number;
        nextRetryAt?: number | null;
        message?: string;
        error?: string;
      }) => void) => () => void;
      startTestTranscription: (deviceId: string) => Promise<{ success: boolean; error?: string }>;
      stopTestTranscription: () => Promise<{ success: boolean }>;
      sendTestAudio: (buffer: ArrayBuffer) => Promise<{ success: boolean }>;
      onTestTranscriptionUpdate: (callback: (data: { text: string; isFinal: boolean }) => void) => () => void;
      getTranscript: () => Promise<string>;
      clearTranscript: () => Promise<{ success: boolean }>;
      getTranscriptEntries: () => Promise<Array<{
        id: string;
        source: 'mic' | 'system';
        text: string;
        speaker: 'you' | 'them';
        timestamp: number;
        isFinal: boolean;
      }>>;
      claudeGetResponse: (params: {
        transcript: string;
        action: string;
        customPrompt?: string;
        modePrompt?: string;
        modeId?: string;
        includeScreenshot?: boolean;
      }) => Promise<void>;
      claudeGetHistory: () => Promise<{ id: string; role: 'user' | 'assistant'; content: string; action?: string; timestamp: number }[]>;
      claudeClearHistory: () => Promise<{ success: boolean }>;
      onClaudeResponse: (callback: (data: {
        type: 'start' | 'delta' | 'done' | 'error' | 'cleared';
        userMessage?: { id: string; role: 'user'; content: string; action?: string; timestamp: number };
        assistantMessage?: { id: string; role: 'assistant'; content: string; timestamp: number };
        messageId?: string;
        text?: string;
        fullText?: string;
        error?: string;
        limitInfo?: { used: number; limit: number; resetAt: string };
        requestMeta?: { includeScreenshot: boolean; screenshotPreviewData?: string };
      }) => void) => () => void;
      syncGetStatus: () => Promise<{ lastSyncAt: string | null; queueSize: number; consecutiveFailures: number }>;
      syncTrigger: () => Promise<{ lastSyncAt: string | null; queueSize: number; consecutiveFailures: number; merged: number }>;
      syncGetLog: () => Promise<Array<{ timestamp: string; status: string; sessionsSynced: number; durationMs: number }>>;
      onSyncProgress: (callback: (data: { phase: string; synced: number; total: number; done: boolean; error?: boolean }) => void) => () => void;
      onSyncConnectionState: (callback: (data: { state: 'connected' | 'reconnecting' | 'disconnected' }) => void) => () => void;
      permissionsGetStatus: () => Promise<{ microphone: string; screen: string; accessibility: string }>;
      permissionsRequestMicrophone: () => Promise<boolean>;
      permissionsRequestScreenRecording: () => Promise<{
        granted: boolean;
        status: string;
        promptAttempted: boolean;
        requiresRelaunch: boolean;
        preferencesOpened: boolean;
      }>;
      permissionsOpenScreenRecording: () => Promise<boolean>;
      permissionsOpenMicrophone: () => Promise<boolean>;
      permissionsRequestAccessibility: () => Promise<boolean>;
      permissionsOpenAccessibility: () => Promise<boolean>;
      meetingRetryTranscription: (meetingId: string) => Promise<unknown>;
      meetingDeleteRecording: (meetingId: string) => Promise<boolean>;
      sendOnboardingCompleted: () => void;
      sendHotkeyToggleRecording: () => void;
      reportRendererError: (payload: { message: string; stack?: string; componentStack?: string }) => void;
      onStealthChanged: (callback: (enabled: boolean) => void) => () => void;
      onHotkeyToggleRecording: (callback: () => void) => () => void;
      onHotkeyToggleShadow: (callback: () => void) => () => void;
      onHotkeyAiSuggestion: (callback: () => void) => () => void;
      onHotkeyClearConversation: (callback: () => void) => () => void;
      onHotkeyScrollUp: (callback: () => void) => () => void;
      onHotkeyScrollDown: (callback: () => void) => () => void;
      onHotkeyMove: (callback: (direction: 'up' | 'down' | 'left' | 'right') => void) => () => void;
      analyticsTrack: (name: string, properties?: Record<string, unknown>) => Promise<void>;
      // Server-attributed client event. Renderer fires this on
      // user actions that matter for support / funnel analysis
      // (recording attempts, checkout opens, etc.). The main
      // process buffers + batches + ships to /api/events. Pro-
      // only at the send layer; on OSS the call resolves to
      // { accepted: false } and nothing is sent.
      trackClientEvent: (
        name: string,
        args?: { sessionId?: string; metadata?: Record<string, unknown> },
      ) => Promise<{ accepted: boolean; reason?: string }>;
      on: (channel: string, callback: (...args: unknown[]) => void) => () => void;

      // Legacy overlay API (used by Settings.tsx, TitleBar.tsx, InputBar.tsx)
      getAiSuggestion: (apiKey: string, transcript: string, question?: string) => Promise<{ success: boolean; text: string; error?: string }>;
      saveSettings: (settings: Record<string, unknown>) => Promise<unknown>;
      toggleStealth: (enabled: boolean) => Promise<unknown>;
      hideWindow: () => void;
      minimizeWindow: () => void;
    };
  }
}

export {};
