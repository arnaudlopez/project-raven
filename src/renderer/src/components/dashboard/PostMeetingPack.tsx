import { useState } from 'react'
import type { PostMeetingPackView } from '../../types/global'

interface PostMeetingPackProps {
  pack: PostMeetingPackView
  onBack: () => void
  onRetry: () => Promise<void>
  onDeleted: () => void
}

export function PostMeetingPack({ pack, onBack, onRetry, onDeleted }: PostMeetingPackProps) {
  const [busy, setBusy] = useState<'retry' | 'export' | 'delete' | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const artifacts = pack.artifacts

  const exportPack = async () => {
    setBusy('export')
    setNotice(null)
    try {
      const path = await window.raven.meetingExportPostMeetingPack(pack.meetingId)
      if (path) setNotice(`Copié dans ${path}`)
    } finally {
      setBusy(null)
    }
  }

  const deletePack = async () => {
    if (!window.confirm('Supprimer définitivement cet enregistrement, sa transcription et son compte-rendu local ?')) return
    setBusy('delete')
    const deleted = await window.raven.meetingDeletePostMeetingPack(pack.meetingId, true)
    setBusy(null)
    if (deleted) onDeleted()
    else setNotice('La suppression n’a pas abouti.')
  }

  const retry = async () => {
    setBusy('retry')
    await onRetry()
    setBusy(null)
  }

  return (
    <div className="h-full overflow-y-auto bg-white">
      <div className="mx-auto max-w-4xl px-6 py-8">
        <button type="button" onClick={onBack} className="text-sm text-gray-500 hover:text-gray-900">← Tous les comptes-rendus</button>
        <div className="mt-5 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-wide text-gray-400">Compte-rendu local</p>
            <h1 className="mt-1 text-2xl font-semibold text-gray-950">{artifacts?.title ?? `Réunion ${pack.meetingId}`}</h1>
            <p className="mt-1 text-xs text-gray-400">{new Date(pack.createdAt).toLocaleString('fr-FR')}</p>
          </div>
          <div className="flex gap-2">
            <button type="button" disabled={busy !== null || pack.state !== 'completed'} onClick={() => { void exportPack() }} className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium disabled:opacity-40">{busy === 'export' ? 'Export…' : 'Exporter'}</button>
            <button type="button" disabled={busy !== null} onClick={() => { void deletePack() }} className="rounded-lg border border-red-200 px-3 py-2 text-xs font-medium text-red-700 disabled:opacity-40">{busy === 'delete' ? 'Suppression…' : 'Supprimer'}</button>
          </div>
        </div>

        {notice && <p className="mt-4 rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-800">{notice}</p>}
        {pack.state !== 'completed' && (
          <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <p className="font-medium text-amber-950">{stateLabel(pack.state)}</p>
            {pack.lastError && <p className="mt-1 text-sm text-amber-800">{pack.lastError}</p>}
            {(pack.state === 'retryable_error' || pack.state === 'waiting_for_key') && (
              <button type="button" disabled={busy !== null} onClick={() => { void retry() }} className="mt-3 rounded-lg bg-amber-900 px-3 py-2 text-xs font-medium text-white disabled:opacity-40">{busy === 'retry' ? 'Nouvelle tentative…' : 'Réessayer'}</button>
            )}
          </div>
        )}

        {artifacts && (
          <div className="mt-8 space-y-8">
            <section><h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">Résumé</h2><p className="mt-3 whitespace-pre-wrap leading-7 text-gray-800">{artifacts.summary}</p></section>
            <section><h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">Points clés</h2><ul className="mt-3 space-y-2 text-gray-800">{artifacts.keyPoints.map((point, index) => <li key={index}>• {point}</li>)}</ul></section>
            <section><h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">Décisions</h2><ul className="mt-3 space-y-2 text-gray-800">{artifacts.decisions.length ? artifacts.decisions.map((decision) => <li key={decision.id}>• {decision.text} <Provenance indexes={decision.sourceSegmentIndexes} /></li>) : <li className="text-gray-400">Aucune décision explicite.</li>}</ul></section>
            <section><h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">Actions</h2><div className="mt-3 space-y-2">{artifacts.actions.length ? artifacts.actions.map((action) => <div key={action.id} className="rounded-lg border border-gray-100 p-3"><p className="font-medium text-gray-900">{action.text}</p><p className="mt-1 text-xs text-gray-500">Responsable : {action.owner ?? 'non défini'} · Échéance : {action.dueDate ?? 'non définie'} <Provenance indexes={action.sourceSegmentIndexes} /></p></div>) : <p className="text-gray-400">Aucune action explicite.</p>}</div></section>
            <section><h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">Transcription finale</h2><div className="mt-3 space-y-3">{pack.transcript?.segments.map((segment, index) => <div key={`${segment.startMs}-${index}`} className="text-sm"><span className="font-mono text-xs text-gray-400">{formatTime(segment.startMs)}</span> <span className="font-medium text-gray-700">{segment.source === 'mic' ? 'Moi' : 'Système'}</span><p className="mt-1 text-gray-700">{segment.text}</p></div>)}</div></section>
          </div>
        )}
      </div>
    </div>
  )
}

function Provenance({ indexes }: { indexes: number[] }) {
  return indexes.length ? <span className="text-xs text-gray-400">segments {indexes.join(', ')}</span> : null
}

function formatTime(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000))
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

function stateLabel(state: PostMeetingPackView['state']): string {
  if (state === 'queued') return 'Compte-rendu en attente'
  if (state === 'transcribing') return 'Transcription OpenAI en cours'
  if (state === 'generating_artifacts') return 'Résumé, décisions et actions en cours'
  if (state === 'waiting_for_key') return 'Clé OpenAI requise'
  if (state === 'retryable_error') return 'Traitement interrompu, sources conservées'
  return 'Compte-rendu prêt'
}
