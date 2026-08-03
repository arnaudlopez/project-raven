import { useEffect, useState } from 'react'
import { createLogger } from '../../../lib/logger'

const log = createLogger('Settings:ApiKeys')

export function ApiKeysTab() {
  const [key, setKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [status, setStatus] = useState<Awaited<ReturnType<typeof window.raven.apiKeyStatus>> | null>(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => {
    window.raven.apiKeyStatus()
      .then(setStatus)
      .catch((error) => log.error('Failed to load API key status:', error))
  }, [])

  const handleSave = async () => {
    const candidate = key.trim()
    if (!candidate) {
      setMessage({ type: 'error', text: 'Saisis une clé OpenAI avant de l’enregistrer.' })
      return
    }

    setSaving(true)
    setMessage(null)
    try {
      const next = await window.raven.openAIApiKeySave(candidate)
      setStatus(next)
      setKey('')
      setShowKey(false)
      setMessage({
        type: 'success',
        text: 'Clé enregistrée. Le Mode Shadow vérifiera la connexion avec GPT Realtime au démarrage.',
      })
    } catch (error) {
      setMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Impossible d’enregistrer la clé.',
      })
    } finally {
      setSaving(false)
    }
  }

  const handleClear = async () => {
    setSaving(true)
    setMessage(null)
    try {
      const next = await window.raven.openAIApiKeySave('')
      setStatus(next)
      setKey('')
      setMessage({ type: 'success', text: 'Clé OpenAI supprimée.' })
    } catch (error) {
      setMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Impossible de supprimer la clé.',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6 max-w-lg">
      <div>
        <h3 className="text-base font-semibold text-gray-900">OpenAI GPT Realtime</h3>
        <p className="mt-1 text-sm text-gray-500">
          Seul GPT Realtime est utilisé par le Mode Shadow. La clé reste dans le processus principal et n’est jamais relue par l’interface.
        </p>
      </div>

      {!status?.secureStorageAvailable && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Le trousseau macOS n’est pas disponible. L’application refusera de stocker une clé en clair.
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label htmlFor="openai-api-key" className="text-sm font-medium text-gray-700">
            Clé API OpenAI
          </label>
          <button
            type="button"
            onClick={() => { void window.raven.openExternal('https://platform.openai.com/api-keys') }}
            className="text-xs text-blue-600 hover:text-blue-700"
          >
            Créer une clé →
          </button>
        </div>
        <div className="relative">
          <input
            id="openai-api-key"
            type={showKey ? 'text' : 'password'}
            value={key}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setKey(event.target.value)
              setMessage(null)
            }}
            placeholder={status?.openai ? '••••••••••••••••  (clé configurée)' : 'sk-…'}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 pr-20 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
          <button
            type="button"
            onClick={() => setShowKey((visible) => !visible)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-500 hover:text-gray-700"
          >
            {showKey ? 'Masquer' : 'Afficher'}
          </button>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className={`h-2 w-2 rounded-full ${status?.openai ? 'bg-green-500' : 'bg-gray-300'}`} />
          <span className="text-gray-500">
            {status?.openai ? 'Clé configurée dans le trousseau macOS' : 'Aucune clé configurée'}
          </span>
        </div>
      </div>

      {message && (
        <div className={`rounded-lg border p-3 text-sm ${
          message.type === 'success'
            ? 'border-green-200 bg-green-50 text-green-700'
            : 'border-red-200 bg-red-50 text-red-700'
        }`}>
          {message.text}
        </div>
      )}

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => { void handleSave() }}
          disabled={saving || !key.trim() || !status?.secureStorageAvailable}
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? 'Enregistrement…' : status?.openai ? 'Remplacer la clé' : 'Enregistrer la clé'}
        </button>
        {status?.openai && (
          <button
            type="button"
            onClick={() => { void handleClear() }}
            disabled={saving}
            className="rounded-lg px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
          >
            Supprimer
          </button>
        )}
      </div>

      <div className="rounded-lg border border-gray-200 bg-gray-50 p-4">
        <p className="text-sm font-medium text-gray-700">Modèle imposé pour le MVP</p>
        <p className="mt-1 text-xs text-gray-500">
          gpt-realtime-2.1 · entrée audio 24 kHz · sortie texte uniquement · réponses hors conversation.
        </p>
      </div>
    </div>
  )
}
