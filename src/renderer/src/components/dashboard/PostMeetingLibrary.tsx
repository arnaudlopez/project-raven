import { useCallback, useEffect, useState } from 'react'
import type { PostMeetingPackSummary, PostMeetingPackView } from '../../types/global'
import { PostMeetingPack } from './PostMeetingPack'
import { PrivacyControls } from './PrivacyControls'

interface PostMeetingLibraryProps { onClose: () => void }

export function PostMeetingLibrary({ onClose }: PostMeetingLibraryProps) {
  const [items, setItems] = useState<PostMeetingPackSummary[]>([])
  const [selected, setSelected] = useState<PostMeetingPackView | null>(null)
  const [loading, setLoading] = useState(true)
  const selectedMeetingId = selected?.meetingId ?? null

  const refresh = useCallback(async () => {
    const packs = await window.raven.meetingListPostMeetingPacks()
    setItems(packs)
    if (selectedMeetingId) {
      const updated = await window.raven.meetingGetPostMeetingPack(selectedMeetingId)
      setSelected(updated)
    }
    setLoading(false)
  }, [selectedMeetingId])

  useEffect(() => {
    void refresh()
    const unsubscribe = window.raven.onPostMeetingJobUpdated(() => { void refresh() })
    return unsubscribe
  }, [refresh])

  const open = async (meetingId: string) => {
    setSelected(await window.raven.meetingGetPostMeetingPack(meetingId))
  }

  const retry = async () => {
    if (!selected) return
    await window.raven.meetingRetryTranscription(selected.meetingId)
    await refresh()
  }

  if (selected) return <PostMeetingPack pack={selected} onBack={() => setSelected(null)} onRetry={retry} onDeleted={() => { setSelected(null); void refresh() }} />

  return (
    <div className="h-full overflow-y-auto bg-white">
      <div className="mx-auto max-w-4xl px-6 py-8">
        <button type="button" onClick={onClose} className="text-sm text-gray-500 hover:text-gray-900">← Réunions</button>
        <h1 className="mt-5 text-2xl font-semibold text-gray-950">Comptes-rendus</h1>
        <p className="mt-1 text-sm text-gray-500">Transcriptions finales, décisions et actions issues des enregistrements consentis.</p>
        <div className="mt-5"><PrivacyControls /></div>
        <div className="mt-7 divide-y divide-gray-100 border-y border-gray-100">
          {loading && <p className="py-8 text-center text-sm text-gray-400">Chargement…</p>}
          {!loading && items.length === 0 && <p className="py-8 text-center text-sm text-gray-400">Aucun compte-rendu. Active Enregistrer pendant une réunion pour en créer un.</p>}
          {items.map((item) => (
            <button type="button" key={item.meetingId} onClick={() => { void open(item.meetingId) }} className="flex w-full items-center justify-between gap-4 py-4 text-left hover:bg-gray-50">
              <div className="min-w-0"><p className="truncate font-medium text-gray-900">{item.title ?? `Réunion ${item.meetingId}`}</p><p className="mt-1 text-xs text-gray-400">{new Date(item.createdAt).toLocaleString('fr-FR')} · {item.attempts} tentative{item.attempts > 1 ? 's' : ''}</p></div>
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs ${item.state === 'completed' ? 'bg-emerald-50 text-emerald-700' : item.state === 'retryable_error' ? 'bg-red-50 text-red-700' : 'bg-blue-50 text-blue-700'}`}>{stateLabel(item.state)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

function stateLabel(state: PostMeetingPackSummary['state']): string {
  if (state === 'completed') return 'Prêt'
  if (state === 'retryable_error') return 'À réessayer'
  if (state === 'waiting_for_key') return 'Clé requise'
  if (state === 'generating_artifacts') return 'Synthèse…'
  if (state === 'transcribing') return 'Transcription…'
  return 'En attente'
}
