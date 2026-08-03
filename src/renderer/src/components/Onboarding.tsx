import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Eye, EyeOff, ExternalLink, Loader2 } from 'lucide-react'
import ravenFullLogo from '../../../../logo/raven_full.svg'

interface OnboardingProps {
  onComplete: () => void
}

type Permission = 'unknown' | 'granted' | 'denied'

export function Onboarding({ onComplete }: OnboardingProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1)
  const [openaiKey, setOpenaiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [secureStorage, setSecureStorage] = useState(true)
  const [microphone, setMicrophone] = useState<Permission>('unknown')
  const [screen, setScreen] = useState<Permission>('unknown')
  const [screenNeedsRestart, setScreenNeedsRestart] = useState(false)
  const [screenRequesting, setScreenRequesting] = useState(false)

  useEffect(() => {
    void window.raven.trackClientEvent('onboarding_started')
    window.raven.apiKeyStatus()
      .then((status) => {
        setSecureStorage(status.secureStorageAvailable)
        // A screen-capture grant requires relaunching on macOS. The OpenAI key
        // was already saved before step 3, so resume there instead of asking
        // the user to enter the secret a second time after the relaunch.
        if (status.openai) setStep(3)
      })
      .catch(() => setSecureStorage(false))
  }, [])

  useEffect(() => {
    if (step !== 3) return
    const refresh = async () => {
      try {
        const status = await window.raven.permissionsGetStatus()
        setMicrophone(status.microphone === 'granted' ? 'granted' : 'denied')
        setScreen(status.screen === 'granted' ? 'granted' : 'denied')
        if (status.screen === 'granted') setScreenNeedsRestart(false)
      } catch {
        // The buttons below remain available when probing fails.
      }
    }
    void refresh()
    const timer = setInterval(() => { void refresh() }, 2000)
    return () => clearInterval(timer)
  }, [step])

  const saveKeyAndContinue = async () => {
    const key = openaiKey.trim()
    if (!key) {
      setError('La clé OpenAI est requise pour utiliser le Mode Shadow.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await window.raven.openAIApiKeySave(key)
      setOpenaiKey('')
      setShowKey(false)
      setStep(3)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Impossible d’enregistrer la clé.')
    } finally {
      setSaving(false)
    }
  }

  const requestMicrophone = async () => {
    try {
      const granted = await window.raven.permissionsRequestMicrophone()
      setMicrophone(granted ? 'granted' : 'denied')
      if (!granted) await window.raven.permissionsOpenMicrophone()
    } catch {
      setMicrophone('denied')
    }
  }

  const requestScreen = async () => {
    setScreenRequesting(true)
    try {
      const result = await window.raven.permissionsRequestScreenRecording()
      if (result.granted) {
        setScreen('granted')
        setScreenNeedsRestart(false)
        return
      }
      setScreen('denied')
      setScreenNeedsRestart(result.requiresRelaunch)
    } catch {
      setScreen('denied')
      setScreenNeedsRestart(false)
    } finally {
      setScreenRequesting(false)
    }
  }

  const finish = async () => {
    setSaving(true)
    try {
      await window.raven.storeSet('onboardingComplete', true)
      window.raven.sendOnboardingCompleted()
      onComplete()
    } finally {
      setSaving(false)
    }
  }

  const permissionRow = (
    title: string,
    description: string,
    value: Permission,
    grant: () => Promise<void>,
    busy = false,
  ) => (
    <div className="flex items-center justify-between rounded-xl border border-gray-200 bg-gray-50 p-4">
      <div>
        <p className="text-sm font-medium text-gray-900">{title}</p>
        <p className="mt-0.5 text-xs text-gray-500">{description}</p>
      </div>
      {value === 'granted' ? (
        <span className="rounded-md bg-green-50 px-2.5 py-1 text-xs font-medium text-green-700">Accordé</span>
      ) : (
        <button
          type="button"
          onClick={() => { void grant() }}
          disabled={busy}
          className="rounded-md bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : 'Autoriser'}
        </button>
      )}
    </div>
  )

  return (
    <div className="flex h-screen flex-col bg-white">
      <div className="h-9 shrink-0" style={{ WebkitAppRegion: 'drag' } as React.CSSProperties} />
      <div className="flex justify-center pb-6">
        {[1, 2, 3, 4].map((item, index) => (
          <div key={item} className="flex items-center">
            <div className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${
              item <= step ? 'bg-blue-600 text-white' : 'border border-gray-200 bg-gray-100 text-gray-400'
            }`}>
              {item < step ? <Check size={12} /> : item}
            </div>
            {index < 3 && <div className={`mx-2 h-0.5 w-12 ${item < step ? 'bg-blue-500' : 'bg-gray-200'}`} />}
          </div>
        ))}
      </div>

      <div className="flex flex-1 items-center justify-center overflow-y-auto">
        <div className="mx-auto w-full max-w-lg px-8 py-4">
          {step === 1 && (
            <div className="text-center">
              <img src={ravenFullLogo} alt="Raven" className="mx-auto mb-5 h-10 object-contain" draggable={false} />
              <h1 className="text-xl font-semibold text-gray-900">Votre copilote de réunion, en temps réel</h1>
              <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-gray-500">
                Deux fonctions indépendantes : Enregistrer crée une copie locale, Mode Shadow écoute la réunion et affiche des suggestions GPT Realtime sans les injecter dans l’historique du modèle.
              </p>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="mx-auto mt-7 flex w-full max-w-[280px] items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-blue-500 to-blue-700 py-2.5 text-sm font-medium text-white"
              >
                Commencer <ArrowRight size={15} />
              </button>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div className="text-center">
                <h2 className="text-lg font-semibold text-gray-900">Connexion à GPT Realtime</h2>
                <p className="mt-1 text-xs text-gray-500">La clé est chiffrée dans le trousseau macOS et reste dans le processus principal.</p>
              </div>
              {!secureStorage && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                  Le trousseau macOS est indisponible. Aucune clé ne sera stockée en clair.
                </div>
              )}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="onboarding-openai-key" className="text-sm font-medium text-gray-700">Clé API OpenAI</label>
                  <button
                    type="button"
                    onClick={() => { void window.raven.openExternal('https://platform.openai.com/api-keys') }}
                    className="flex items-center gap-1 text-xs font-medium text-blue-600"
                  >
                    Créer une clé <ExternalLink size={10} />
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="onboarding-openai-key"
                    type={showKey ? 'text' : 'password'}
                    value={openaiKey}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => { setOpenaiKey(event.target.value); setError(null) }}
                    placeholder="sk-…"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2.5 pr-10 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  {openaiKey && (
                    <button type="button" onClick={() => setShowKey((value) => !value)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400">
                      {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  )}
                </div>
                <p className="text-xs text-gray-400">Modèle utilisé : gpt-realtime-2.1, sortie texte uniquement.</p>
              </div>
              {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
              <div className="flex gap-3">
                <button type="button" onClick={() => setStep(1)} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gray-100 py-2.5 text-sm font-medium text-gray-700">
                  <ArrowLeft size={14} /> Retour
                </button>
                <button
                  type="button"
                  onClick={() => { void saveKeyAndContinue() }}
                  disabled={!openaiKey.trim() || saving || !secureStorage}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 py-2.5 text-sm font-medium text-white disabled:opacity-50"
                >
                  {saving ? <Loader2 size={14} className="animate-spin" /> : <ArrowRight size={14} />} Continuer
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div className="text-center">
                <h2 className="text-lg font-semibold text-gray-900">Autorisations audio macOS</h2>
                <p className="mt-1 text-xs text-gray-500">Elles sont requises seulement au moment où vous activez une fonction.</p>
              </div>
              <div className="space-y-3">
                {permissionRow('Microphone', 'Capture votre voix.', microphone, requestMicrophone)}
                {permissionRow('Enregistrement de l’écran', 'Capture le son des autres participants.', screen, requestScreen, screenRequesting)}
              </div>
              {screenNeedsRestart && screen !== 'granted' && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  Raven a demandé l’accès à macOS. Activez Raven dans Réglages Système si nécessaire, puis relancez l’application.
                  <button type="button" onClick={() => { void window.raven.relaunchApp() }} className="ml-2 font-semibold underline">Relancer</button>
                </div>
              )}
              <div className="flex gap-3">
                <button type="button" onClick={() => setStep(2)} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gray-100 py-2.5 text-sm font-medium text-gray-700"><ArrowLeft size={14} /> Retour</button>
                <button
                  type="button"
                  onClick={() => setStep(4)}
                  disabled={microphone !== 'granted' || screen !== 'granted'}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 py-2.5 text-sm font-medium text-white disabled:opacity-50"
                >
                  Continuer <ArrowRight size={14} />
                </button>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-6 text-center">
              <div>
                <h2 className="text-lg font-semibold text-gray-900">Prêt pour une première réunion</h2>
                <p className="mx-auto mt-2 max-w-md text-sm text-gray-500">
                  Activez Enregistrer, Mode Shadow, ou les deux. Désactiver l’un coupe immédiatement son flux sans interrompre l’autre.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 text-left">
                <div className="rounded-xl border border-gray-200 p-4"><p className="text-sm font-semibold text-gray-900">Enregistrer</p><p className="mt-1 text-xs text-gray-500">Audio local progressif, séparé micro/système.</p></div>
                <div className="rounded-xl border border-blue-200 bg-blue-50 p-4"><p className="text-sm font-semibold text-blue-900">Mode Shadow</p><p className="mt-1 text-xs text-blue-700">Suggestions GPT Realtime hors conversation.</p></div>
              </div>
              <button type="button" onClick={() => { void finish() }} disabled={saving} className="mx-auto flex w-full max-w-[280px] items-center justify-center gap-2 rounded-xl bg-blue-600 py-2.5 text-sm font-medium text-white disabled:opacity-50">
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Ouvrir l’application
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
