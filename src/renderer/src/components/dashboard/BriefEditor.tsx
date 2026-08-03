import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import type { MeetingBrief } from '../../types/global'

interface BriefEditorProps {
  open: boolean
  onClose: () => void
}

const lines = (values: string[]): string => values.join('\n')
const splitLines = (value: string): string[] => value.split('\n').map((item) => item.trim()).filter(Boolean)

export function BriefEditor({ open, onClose }: BriefEditorProps) {
  const [brief, setBrief] = useState<MeetingBrief | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setError('')
    window.raven.meetingGetBrief().then(setBrief).catch((reason) => setError(String(reason)))
  }, [open])

  if (!open) return null

  const update = (patch: Partial<MeetingBrief>) => setBrief((current) => current ? { ...current, ...patch } : current)
  const updateIdentity = (patch: Partial<MeetingBrief['identity']>) => setBrief((current) => current ? { ...current, identity: { ...current.identity, ...patch } } : current)
  const updateQuestions = (patch: Partial<MeetingBrief['questions']>) => setBrief((current) => current ? { ...current, questions: { ...current.questions, ...patch } } : current)
  const updateContext = (patch: Partial<MeetingBrief['context']>) => setBrief((current) => current ? { ...current, context: { ...current.context, ...patch } } : current)

  const save = async () => {
    if (!brief) return
    setSaving(true)
    setError('')
    try {
      setBrief(await window.raven.meetingSaveBrief(brief))
      onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/35 p-6" role="dialog" aria-modal="true" aria-label="Brief de réunion">
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Brief de réunion</h2>
            <p className="text-xs text-gray-500">Un même moteur s’adapte à ta réunion grâce à ce contexte.</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-gray-400 hover:bg-gray-100"><X size={18} /></button>
        </div>
        {!brief ? (
          <div className="p-8 text-sm text-gray-500">Chargement…</div>
        ) : (
          <div className="grid flex-1 gap-4 overflow-y-auto p-6 md:grid-cols-2">
            <div className="md:col-span-2"><Field label="Brief libre transmis au copilote" value={brief.narrative} onChange={(narrative) => update({ narrative })} multiline /></div>
            <Field label="Objectif" value={brief.objective} onChange={(objective) => update({ objective })} multiline />
            <Field label="Définition du succès" value={brief.successDefinition} onChange={(successDefinition) => update({ successDefinition })} multiline />
            <Field label="Mon rôle" value={brief.identity.role} onChange={(role) => updateIdentity({ role })} />
            <Field label="Mon mandat / autorité" value={brief.identity.authority} onChange={(authority) => updateIdentity({ authority })} multiline />
            <Field label="Ton souhaité" value={brief.identity.tone} onChange={(tone) => updateIdentity({ tone })} />
            <Field label="Résultats attendus (un par ligne)" value={lines(brief.expectedOutcomes)} onChange={(value) => update({ expectedOutcomes: splitLines(value) })} multiline />
            <Field label="Contraintes (une par ligne)" value={lines(brief.identity.constraints)} onChange={(value) => updateIdentity({ constraints: splitLines(value) })} multiline />
            <Field label="Engagements interdits (un par ligne)" value={lines(brief.identity.forbiddenCommitments)} onChange={(value) => updateIdentity({ forbiddenCommitments: splitLines(value) })} multiline />
            <Field label="Questions requises (une par ligne)" value={lines(brief.questions.required)} onChange={(value) => updateQuestions({ required: splitLines(value) })} multiline />
            <Field label="Questions interdites (une par ligne)" value={lines(brief.questions.forbidden)} onChange={(value) => updateQuestions({ forbidden: splitLines(value) })} multiline />
            <div className="md:col-span-2"><Field label="Notes et vocabulaire métier" value={brief.context.notes} onChange={(notes) => updateContext({ notes })} multiline /></div>
          </div>
        )}
        <div className="flex items-center justify-between border-t px-6 py-4">
          <span className="text-xs text-red-600">{error}</span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-gray-600 hover:bg-gray-100">Annuler</button>
            <button type="button" disabled={!brief || saving} onClick={() => { void save() }} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{saving ? 'Enregistrement…' : 'Enregistrer'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}

function Field({ label, value, onChange, multiline = false }: { label: string; value: string; onChange: (value: string) => void; multiline?: boolean }) {
  const className = 'mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-900 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100'
  return (
    <label className="block text-xs font-medium text-gray-600">
      {label}
      {multiline
        ? <textarea rows={3} className={className} value={value} onChange={(event) => onChange(event.target.value)} />
        : <input className={className} value={value} onChange={(event) => onChange(event.target.value)} />}
    </label>
  )
}
