import { useState, useEffect, useCallback, lazy, Suspense } from 'react'
import { Cloud } from 'lucide-react'
import { createLogger } from '../../lib/logger'
import { Header } from './Header'
import { useAppMode } from '../../hooks/useAppMode'

const log = createLogger('Dashboard')
import { SessionList } from './SessionList'
import { RecordingChip } from './RecordingChip'
import { SessionDetail } from './SessionDetail'
import { SettingsModal } from './SettingsModal'
import { SearchResultsView } from './SearchResultsView'
import { UpdateBanner } from './UpdateBanner'
import { BriefEditor } from './BriefEditor'
import { PostMeetingLibrary } from './PostMeetingLibrary'
import { ShadowPreparationModal } from './ShadowPreparationModal'

type OverlayTourProps = { onBack: () => void; onNext: () => void }

function OverlayTourFallback(_props: OverlayTourProps): JSX.Element {
  return <div />
}

const overlayTourLoaders = import.meta.glob('../../../../pro/renderer/onboarding/OverlayTour.tsx')
const loadOverlayTour = Object.values(overlayTourLoaders)[0] as
  | (() => Promise<{ OverlayTour: React.ComponentType<OverlayTourProps> }>) | undefined

const OverlayTour = lazy<React.ComponentType<OverlayTourProps>>(async () => {
  if (loadOverlayTour) {
    try {
      const mod = await loadOverlayTour()
      return { default: mod.OverlayTour }
    } catch {
      return { default: OverlayTourFallback }
    }
  }
  return { default: OverlayTourFallback }
})

interface TranscriptEntry {
  id: string
  source: 'mic' | 'system'
  text: string
  timestamp: number
  isFinal: boolean
}

interface SessionDetailData {
  id: string
  title: string
  transcript: TranscriptEntry[]
  summary: string | null
  insightsJson?: string | null
  durationSeconds: number
  startedAt: number
  modeId: string | null
}

interface DashboardProps {
  initialUserProfile?: { name: string; email: string; avatarUrl: string | null } | null
  initialSubscription?: { plan: string; status: string; currentPeriodEnd: string | null } | null
}

export function Dashboard({ initialUserProfile, initialSubscription }: DashboardProps = {}) {
  const { isPro } = useAppMode()
  const [stealth, setStealth] = useState(false)
  const [audioState, setAudioState] = useState<Awaited<ReturnType<typeof window.raven.meetingGetAudioState>> | null>(null)
  const [recordingStartedAt, setRecordingStartedAt] = useState<number | null>(null)
  const isRecording = audioState?.recordingEnabled ?? false
  const [syncProgress, setSyncProgress] = useState<{ synced: number; total: number; done: boolean; error?: boolean } | null>(null)
  const [activeSession, setActiveSession] = useState<{ id: string; title: string; startedAt: number } | null>(null)
  const [recordingDuration, setRecordingDuration] = useState(0)
  const [selectedSession, setSelectedSession] = useState<SessionDetailData | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsInitialTab, setSettingsInitialTab] = useState<'general' | 'billing' | undefined>(undefined)
  const [showOverlayTour, setShowOverlayTour] = useState(false)
  const [subscription, setSubscription] = useState(initialSubscription)
  const [searchQuery, setSearchQuery] = useState('')
  const [activeSearchQuery, setActiveSearchQuery] = useState<string | null>(null)
  const [briefEditorOpen, setBriefEditorOpen] = useState(false)
  const [shadowPreparationOpen, setShadowPreparationOpen] = useState(false)
  const [postMeetingOpen, setPostMeetingOpen] = useState(false)

  useEffect(() => {
    async function loadState() {
      const val = await window.raven.storeGet('stealthEnabled')
      setStealth(val as boolean)
    }
    loadState()

    const unsub = window.raven.onStealthChanged((enabled) => {
      setStealth(enabled)
    })

    const unsubAudio = window.raven.onMeetingAudioStateChanged(setAudioState)
    const unsubShadowPreparation = window.raven.onShadowPreparationRequested(() => setShadowPreparationOpen(true))

    const unsubSessionUpdated = window.raven.sessions.onSessionUpdated((session) => {
      if (!session) return
      setActiveSession((prev) => {
        if (prev && prev.id !== session.id) return prev
        return {
          id: session.id,
          title: session.title || prev?.title || 'Untitled session',
          startedAt: session.startedAt || prev?.startedAt || Date.now(),
        }
      })
    })

    const unsubListUpdated = window.raven.sessions.onListUpdated(() => {
      setSelectedSession((prev) => {
        if (!prev) return prev
        const prevId = prev.id
        window.raven.sessions.get(prevId).then((updated) => {
          if (updated) {
            setSelectedSession((current) => current?.id === prevId ? updated : current)
          }
        }).catch(() => {})
        return prev
      })
    })

    window.raven.meetingGetAudioState()
      .then(setAudioState)
      .catch((err) => log.error('Failed to get meeting audio state:', err))

    const unsubTraySettings = window.raven.on('tray:open-settings', () => {
      setSettingsOpen(true)
    })

    return () => {
      unsub()
      unsubAudio()
      unsubShadowPreparation()
      unsubSessionUpdated()
      unsubListUpdated()
      unsubTraySettings()
    }
  }, [])

  useEffect(() => {
    if (initialSubscription) setSubscription(initialSubscription)
  }, [initialSubscription])

  useEffect(() => {
    if (!isPro || subscription) return
    window.raven.authGetSubscription?.().then((sub) => {
      if (sub) setSubscription(sub)
    }).catch(() => {})
  }, [isPro, subscription])

  // Without this, the top-level ON_HOLD banner would stay visible until
  // the user restarts the app, even after they fix their payment method
  // through the portal. BillingTab already listens for this event to
  // refresh itself; the banner lives a layer up so it needs its own
  // subscription refresh.
  useEffect(() => {
    if (!isPro) return
    const unsub = window.raven.on('billing:success', () => {
      window.raven.authGetSubscription?.().then((sub) => {
        if (sub) setSubscription(sub)
      }).catch(() => {})
    })
    return unsub
  }, [isPro])

  useEffect(() => {
    if (!isPro) return
    try {
      const unsub = window.raven.onSyncProgress((data) => {
        if (data.done) {
          // Keep the actual synced count (not data.total) so the
          // terminal frame is truthful. Before the 2026-05-11 fix the
          // success path collapsed `synced` to `data.total` on done,
          // which on the new auth_expired/error/network_error paths
          // (where synced may be < total) would render the false
          // text "Uploaded N sessions to cloud" even though the
          // backend rejected the batch. error:true now keeps the
          // partial count and lets the UI render "Sync interrupted".
          setTimeout(() => setSyncProgress(null), 3000)
          setSyncProgress({ synced: data.synced, total: data.total, done: true, error: data.error })
        } else {
          setSyncProgress({ synced: data.synced, total: data.total, done: false })
        }
      })
      return unsub
    } catch {
      // sync not available
    }
  }, [isPro])

  useEffect(() => {
    if (!isRecording) {
      setRecordingDuration(0)
      setRecordingStartedAt(null)
      return
    }

    const startedAt = recordingStartedAt ?? Date.now()
    if (recordingStartedAt === null) setRecordingStartedAt(startedAt)

    const tick = () => {
      const elapsed = Math.floor((Date.now() - startedAt) / 1000)
      setRecordingDuration(elapsed)
    }

    tick()
    const interval = setInterval(tick, 1000)
    return () => clearInterval(interval)
  }, [isRecording, recordingStartedAt])

  const handleToggleStealth = async () => {
    const newValue = !stealth
    await window.raven.windowSetStealth(newValue)
    setStealth(newValue)
  }

  const handleToggleRecording = async () => {
    const enabled = !isRecording
    const result = await window.raven.meetingSetRecordingEnabled(enabled)
    setAudioState(result.state)
    if (result.success && enabled) await window.raven.windowShowOverlay()
  }

  const handleToggleShadow = async () => {
    if (!(audioState?.shadowEnabled ?? false)) {
      setShadowPreparationOpen(true)
      return
    }
    const result = await window.raven.shadowEnd()
    setAudioState(result.state)
  }

  const handleOpenSettings = () => {
    setSettingsInitialTab(undefined)
    setSettingsOpen(true)
  }

  const handleOpenBilling = () => {
    setSettingsInitialTab('billing')
    setSettingsOpen(true)
  }

  // Lapsed subscribers (ON_HOLD / CANCELED / INACTIVE with a paid plan
  // on file) skip the Settings modal and go straight to the Dodo
  // customer portal. Routing them through Settings first only showed
  // a plan-picker card with a default interval that didn't match what
  // they actually had (e.g. their real sub is Monthly, our card
  // defaulted to Yearly), which was confusing. The portal shows the
  // authoritative plan + payment method directly. Falls back to the
  // Settings view if the portal IPC fails so the user isn't stuck.
  const handleResumeSubscription = async () => {
    try {
      const result = await window.raven.authOpenBillingPortal()
      if (!result.success) {
        log.error('Failed to open billing portal:', result.error)
        handleOpenBilling()
      }
    } catch (error) {
      log.error('Failed to open billing portal:', error)
      handleOpenBilling()
    }
  }

  const handleSessionSelect = async (session: { id: string }) => {
    try {
      const fullSession = await window.raven.sessions.get(session.id)
      if (fullSession) {
        setSelectedSession(fullSession)
      }
    } catch (error) {
      log.error('Failed to load session:', error)
    }
  }

  const handleBackToList = () => {
    setSelectedSession(null)
  }

  const handleSearchSubmit = useCallback((query: string) => {
    setActiveSearchQuery(query)
    setSelectedSession(null)
  }, [])

  const handleSearchBack = useCallback(() => {
    setActiveSearchQuery(null)
    setSearchQuery('')
  }, [])

  const handleUpdateTitle = async (sessionId: string, newTitle: string) => {
    try {
      await window.raven.sessions.updateTitle(sessionId, newTitle)
      setSelectedSession((prev) => (prev ? { ...prev, title: newTitle } : null))
    } catch (error) {
      log.error('Failed to update title:', error)
    }
  }

  return (
    <div className="flex flex-col h-screen bg-white">
      {/* Custom title bar - draggable, centered title */}
      <div
        className="flex items-center justify-center shrink-0 h-9 bg-white border-b border-gray-100 text-xs font-medium text-gray-400 select-none"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        Raven
      </div>
      <Header
        stealth={stealth}
        onToggleStealth={handleToggleStealth}
        audioState={audioState}
        onToggleRecording={() => { void handleToggleRecording() }}
        onToggleShadow={() => { void handleToggleShadow() }}
        onOpenSettings={handleOpenSettings}
        onReplayTour={isPro ? () => setShowOverlayTour(true) : undefined}
        initialUserProfile={initialUserProfile}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onSearchSubmit={handleSearchSubmit}
        onSessionSelect={handleSessionSelect}
      />

      {isPro && <UpdateBanner />}

      <div className="flex shrink-0 items-center justify-between border-b border-blue-100 bg-blue-50/70 px-4 py-2">
        <div className="min-w-0">
          <p className="text-xs font-medium text-blue-900">Copilote généraliste</p>
          <p className="truncate text-[11px] text-blue-600">Prépare son objectif, ton mandat et ses garde-fous avant la réunion.</p>
        </div>
        <div className="ml-3 flex shrink-0 gap-2">
          <button type="button" onClick={() => setPostMeetingOpen(true)} className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50">Comptes-rendus</button>
          <button type="button" onClick={() => setBriefEditorOpen(true)} className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50">Brief permanent</button>
          <button type="button" onClick={() => setShadowPreparationOpen(true)} className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700">{audioState?.shadowEnabled ? 'Adapter Shadow' : 'Préparer Shadow'}</button>
        </div>
      </div>

      {syncProgress && (
        <div className={`shrink-0 flex items-center gap-3 px-4 py-2 border-b ${
          syncProgress.error
            ? 'bg-amber-50 border-amber-100'
            : 'bg-blue-50 border-blue-100'
        }`}>
          <Cloud size={16} className={`shrink-0 ${syncProgress.error ? 'text-amber-600' : 'text-blue-500'}`} />
          <div className="flex-1 min-w-0">
            <div className={`flex items-center justify-between text-xs mb-1 ${
              syncProgress.error ? 'text-amber-700' : 'text-blue-700'
            }`}>
              <span>
                {syncProgress.error
                  ? `Sync interrupted${syncProgress.synced > 0 ? ` - uploaded ${syncProgress.synced} of ${syncProgress.total}` : ''}. Will retry shortly.`
                  : syncProgress.done
                  ? `Uploaded ${syncProgress.total} session${syncProgress.total > 1 ? 's' : ''} to cloud`
                  : `Uploading sessions to cloud... ${syncProgress.synced} of ${syncProgress.total}`}
              </span>
              <span className={syncProgress.error ? 'text-amber-600' : 'text-blue-500'}>
                {syncProgress.error
                  ? 'Paused'
                  : syncProgress.done
                  ? 'Done'
                  : `${Math.round((syncProgress.synced / syncProgress.total) * 100)}%`}
              </span>
            </div>
            <div className={`w-full h-1 rounded-full overflow-hidden ${
              syncProgress.error ? 'bg-amber-100' : 'bg-blue-100'
            }`}>
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  syncProgress.error
                    ? 'bg-amber-500'
                    : syncProgress.done
                    ? 'bg-green-500'
                    : 'bg-blue-500'
                }`}
                style={{ width: `${Math.round((syncProgress.synced / syncProgress.total) * 100)}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Show the same Upgrade banner whenever the user is effectively
          on the free tier - either they've always been FREE, or their
          paid subscription is in a non-ACTIVE state (ON_HOLD, CANCELED,
          INACTIVE). The backend already treats non-ACTIVE as FREE for
          session length and daily caps, so lapsed users already have
          the free-tier experience; one banner reflects that uniformly.
          Copy stays generic so it reads naturally for first-time
          upgraders and lapsed users alike. */}
      {isPro
        && !isRecording
        && subscription
        && (subscription.plan === 'FREE' || subscription.status !== 'ACTIVE') && (
        <div className="shrink-0 flex items-center justify-between px-4 py-2.5 bg-gradient-to-r from-purple-600 to-blue-600 text-white">
          <div className="flex items-center gap-2 min-w-0">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0">
              <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" />
            </svg>
            <span className="text-sm font-medium truncate">Unlock unlimited sessions, AI responses, and meeting insights.</span>
          </div>
          <button
            onClick={subscription.plan !== 'FREE' ? handleResumeSubscription : handleOpenBilling}
            className="px-3 py-1 bg-white text-purple-700 text-xs font-semibold rounded-md hover:bg-white/90 transition-colors shrink-0 ml-3"
          >
            {subscription.plan !== 'FREE' ? 'Resume Pro' : 'Upgrade to Pro'}
          </button>
        </div>
      )}

      <div className="flex-1 flex flex-col overflow-hidden">
        {postMeetingOpen ? (
          <PostMeetingLibrary onClose={() => setPostMeetingOpen(false)} />
        ) : selectedSession ? (
          <SessionDetail
            session={selectedSession}
            onBack={handleBackToList}
            onUpdateTitle={handleUpdateTitle}
          />
        ) : activeSearchQuery ? (
          <SearchResultsView
            query={activeSearchQuery}
            onBack={handleSearchBack}
            onSessionSelect={handleSessionSelect}
          />
        ) : (
          <SessionList
            onSessionSelect={handleSessionSelect}
            activeSessionId={activeSession?.id || null}
            searchQuery={searchQuery}
            activeSession={
              activeSession
                ? { ...activeSession, durationSeconds: recordingDuration }
                : null
            }
          />
        )}
      </div>

      {isRecording && (
        <RecordingChip
          sessionTitle={activeSession?.title || 'Enregistrement local'}
          duration={recordingDuration}
          onStop={() => { void handleToggleRecording() }}
        />
      )}

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => { setSettingsOpen(false); setSettingsInitialTab(undefined) }}
        // Pass the CURRENT subscription state, not the initial prop. The
        // state stays in sync via billing:success refresh, focus-based
        // refresh, and the auth:subscription-may-change poller. Passing
        // the raw prop (which never updates post-mount) would show stale
        // data for up to the first render of BillingTab before its own
        // refetch lands.
        initialSubscription={subscription}
        initialTab={settingsInitialTab}
      />

      <BriefEditor open={briefEditorOpen} onClose={() => setBriefEditorOpen(false)} />
      <ShadowPreparationModal
        open={shadowPreparationOpen}
        active={audioState?.shadowEnabled ?? false}
        onClose={() => setShadowPreparationOpen(false)}
        onStarted={(state) => {
          setAudioState(state)
          if (state.shadowEnabled) void window.raven.windowShowOverlay()
        }}
      />

      {showOverlayTour && (
        <div className="fixed inset-0 z-[300] bg-white">
          <Suspense fallback={<div className="flex items-center justify-center h-full text-gray-400">Loading...</div>}>
            <div className="flex items-center justify-center h-full">
              <div className="w-full max-w-md px-6">
                <OverlayTour
                  onBack={() => setShowOverlayTour(false)}
                  onNext={() => setShowOverlayTour(false)}
                />
              </div>
            </div>
          </Suspense>
        </div>
      )}
    </div>
  )
}
