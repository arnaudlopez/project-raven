import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, Sparkles, X } from 'lucide-react'
import type { MeetingBrief, ShadowBriefProposal, ShadowPreparation, ShadowProfile } from '../../types/global'

interface Props {
  open: boolean
  active: boolean
  onClose: () => void
  onStarted: (state: Awaited<ReturnType<typeof window.raven.meetingGetAudioState>>) => void
}

const lines = (values: string[]): string => values.join('\n')
const splitLines = (value: string): string[] => value.split('\n').map((item) => item.trim()).filter(Boolean)

export function ShadowPreparationModal({ open, active, onClose, onStarted }: Props) {
  const [configuration, setConfiguration] = useState<ShadowPreparation | null>(null)
  const [expandedPolicy, setExpandedPolicy] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [composing, setComposing] = useState(false)
  const [saved, setSaved] = useState(false)
  const [proposals, setProposals] = useState<ShadowBriefProposal[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setError('')
    setProposals([])
    setSaved(false)
    Promise.all([window.raven.shadowGetPreparation(), window.raven.shadowGetRunState()])
      .then(([prepared, state]) => {
        setConfiguration(state.run?.status === 'RUNNING' && state.brief && state.profile
          ? { brief: state.brief, profile: state.profile, retainCoachHistory: state.run.retainCoachHistory }
          : prepared)
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : String(reason)))
  }, [open])

  if (!open) return null

  const updateBrief = (patch: Partial<MeetingBrief>) => setConfiguration((current) => current
    ? { ...current, brief: { ...current.brief, ...patch } }
    : current)
  const updateProfile = (patch: Partial<ShadowProfile>) => setConfiguration((current) => current
    ? { ...current, profile: { ...current.profile, ...patch } }
    : current)

  const submit = async () => {
    if (!configuration) return
    setBusy(true)
    setError('')
    try {
      if (active) {
        await window.raven.shadowUpdateConfig({ brief: configuration.brief, profile: configuration.profile })
      } else {
        const result = await window.raven.shadowStart(configuration)
        onStarted(result.state)
        if (!result.success) throw new Error(result.error || 'Impossible de démarrer le Mode Shadow.')
      }
      onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  const composeFromKnowledge = async () => {
    if (!configuration) return
    setComposing(true)
    setError('')
    try {
      const draft = await window.raven.shadowComposeBrief({ brief: configuration.brief, profile: configuration.profile })
      setProposals(draft.proposals)
      if (draft.proposals.length > 0) setConfiguration({ ...configuration, brief: draft.brief, profile: draft.profile })
    } catch (reason) {
      setError(`Connaissances indisponibles : ${reason instanceof Error ? reason.message : String(reason)}. Les valeurs actuelles restent utilisables.`)
    } finally {
      setComposing(false)
    }
  }

  const saveAsDefault = async () => {
    if (!configuration) return
    setBusy(true)
    setError('')
    try {
      setConfiguration(await window.raven.shadowSaveDefault(configuration))
      setSaved(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[250] flex items-center justify-center bg-slate-950/55 p-5" role="dialog" aria-modal="true" aria-label="Préparer le Mode Shadow">
      <div className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <header className="flex items-center justify-between border-b border-slate-200 px-7 py-5">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-600 text-white"><Sparkles size={20} /></span>
            <div>
              <h2 className="text-xl font-semibold text-slate-950">{active ? 'Adapter le copilote en direct' : 'Préparer cette session Shadow'}</h2>
              <p className="text-sm text-slate-500">Valide ce qu’il doit comprendre, surveiller et afficher avant l’écoute.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"><X size={20} /></button>
        </header>

        {!configuration ? <div className="p-10 text-sm text-slate-500">Chargement…</div> : (
          <div className="grid flex-1 gap-6 overflow-y-auto p-7 lg:grid-cols-[1.05fr_0.95fr]">
            <section className="space-y-4">
              <SectionTitle number="1" title="Contexte de la réunion" description="Le brief libre est le moyen le plus direct de décrire la situation." />
              <button type="button" disabled={composing} onClick={() => { void composeFromKnowledge() }} className="inline-flex items-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-700 hover:bg-violet-100 disabled:opacity-50"><Sparkles size={14} />{composing ? 'Recherche…' : 'Enrichir depuis mes connaissances'}</button>
              {proposals.length > 0 && <div className="rounded-xl border border-violet-100 bg-violet-50/60 p-3 text-xs text-violet-800"><p className="font-semibold">Proposition appliquée au brouillon — à valider</p><p className="mt-1">Sources : {[...new Set(proposals.flatMap((proposal) => proposal.sources.map((source) => source.fileName)))].join(', ')}</p></div>}
              {!composing && proposals.length === 0 && configuration.brief.context.modeId && <p className="text-[11px] text-slate-400">Les propositions RAG restent identifiées et ne démarrent jamais Shadow automatiquement.</p>}
              <Field label="Brief libre" value={configuration.brief.narrative} onChange={(narrative) => updateBrief({ narrative })} rows={6} placeholder="Tu es le copilote privé d’Arnaud…" />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Objectif" value={configuration.brief.objective} onChange={(objective) => updateBrief({ objective })} rows={3} />
                <Field label="Définition du succès" value={configuration.brief.successDefinition} onChange={(successDefinition) => updateBrief({ successDefinition })} rows={3} />
                <Field label="Mon rôle" value={configuration.brief.identity.role} onChange={(role) => updateBrief({ identity: { ...configuration.brief.identity, role } })} />
                <Field label="Mon mandat / autorité" value={configuration.brief.identity.authority} onChange={(authority) => updateBrief({ identity: { ...configuration.brief.identity, authority } })} rows={3} />
              </div>
              <Field
                label="Participants (une ligne par personne : Nom — rôle)"
                value={configuration.brief.participants.map((item) => `${item.name} — ${item.role}`).join('\n')}
                onChange={(value) => updateBrief({ participants: splitLines(value).map((item, index) => {
                  const [name, ...role] = item.split(/\s+[—-]\s+/)
                  return { id: `participant-${index + 1}`, name: name.trim(), role: role.join(' — ').trim(), interests: [] }
                }) })}
                rows={4}
                placeholder={'Arnaud — Product Manager\nSamuel — Directeur de SSII'}
              />
              <SectionTitle number="2" title="Comportement du copilote" description="Ces réglages s’appliquent à toutes les cartes actives." />
              <Field label="Mission" value={configuration.profile.mission} onChange={(mission) => updateProfile({ mission })} rows={4} />
              <Field label="Style des recommandations" value={configuration.profile.style} onChange={(style) => updateProfile({ style })} rows={3} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Points à surveiller (un par ligne)" value={lines(configuration.profile.watchFor)} onChange={(value) => updateProfile({ watchFor: splitLines(value) })} rows={4} />
                <Field label="Comportements interdits (un par ligne)" value={lines(configuration.profile.forbiddenBehaviors)} onChange={(value) => updateProfile({ forbiddenBehaviors: splitLines(value) })} rows={4} />
              </div>
            </section>

            <section className="space-y-4">
              <SectionTitle number="3" title="Cartes affichées" description="Active seulement les familles utiles et précise leur objectif." />
              <div className="space-y-3">
                {configuration.profile.cardPolicies.map((policy, index) => {
                  const expanded = expandedPolicy === policy.id
                  const updatePolicy = (patch: Partial<typeof policy>) => updateProfile({
                    cardPolicies: configuration.profile.cardPolicies.map((candidate, candidateIndex) => candidateIndex === index ? { ...candidate, ...patch } : candidate),
                  })
                  return (
                    <article key={policy.id} className={`rounded-2xl border ${policy.enabled ? 'border-blue-200 bg-blue-50/40' : 'border-slate-200 bg-slate-50'}`}>
                      <div className="flex items-center gap-3 p-4">
                        <button type="button" onClick={() => updatePolicy({ enabled: !policy.enabled })} className={`relative h-6 w-11 rounded-full transition ${policy.enabled ? 'bg-blue-600' : 'bg-slate-300'}`} aria-pressed={policy.enabled}>
                          <span className={`absolute top-1 h-4 w-4 rounded-full bg-white transition ${policy.enabled ? 'left-6' : 'left-1'}`} />
                        </button>
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-slate-900">{policy.label}</p>
                          <p className="truncate text-xs text-slate-500">{policy.objective}</p>
                        </div>
                        <span className="rounded-lg bg-white px-2 py-1 text-[10px] font-semibold text-slate-500 ring-1 ring-slate-200">max {policy.maxActive}</span>
                        <button type="button" onClick={() => setExpandedPolicy(expanded ? null : policy.id)} className="rounded-lg p-2 text-slate-500 hover:bg-white">{expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</button>
                      </div>
                      {expanded && (
                        <div className="grid gap-3 border-t border-slate-200 p-4">
                          <Field label="Libellé" value={policy.label} onChange={(label) => updatePolicy({ label })} />
                          <Field label="Objectif de la carte" value={policy.objective} onChange={(objective) => updatePolicy({ objective })} rows={3} />
                          <Field label="Quand la générer" value={policy.trigger} onChange={(trigger) => updatePolicy({ trigger })} rows={3} />
                          <Field label="Consignes de rédaction" value={policy.instructions} onChange={(instructions) => updatePolicy({ instructions })} rows={3} />
                          <Field label="Exemple" value={policy.example} onChange={(example) => updatePolicy({ example })} rows={2} />
                          <label className="text-xs font-medium text-slate-600">Nombre maximum visible
                            <input type="number" min={0} max={7} value={policy.maxActive} onChange={(event) => updatePolicy({ maxActive: Number(event.target.value) })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400" />
                          </label>
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
              {!active && (
                <label className="flex items-start gap-3 rounded-2xl border border-slate-200 p-4 text-sm text-slate-700">
                  <input type="checkbox" checked={configuration.retainCoachHistory} onChange={(event) => setConfiguration({ ...configuration, retainCoachHistory: event.target.checked })} className="mt-0.5" />
                  <span><strong className="block text-slate-900">Conserver l’historique des conseils</strong>Les cartes et leurs horodatages seront visibles dans la session. Aucun audio ni transcript n’est créé sans Enregistrer.</span>
                </label>
              )}
            </section>
          </div>
        )}

        <footer className="flex items-center justify-between border-t border-slate-200 px-7 py-5">
          <p className="max-w-2xl text-xs text-slate-500">Shadow et Enregistrer restent indépendants. Le modèle répond uniquement en texte dans ton overlay.</p>
          <div className="flex items-center gap-3">
            {error && <span className="max-w-sm text-right text-xs text-red-600">{error}</span>}
            {saved && <span className="text-xs font-medium text-emerald-600">Défaut enregistré</span>}
            <button type="button" onClick={onClose} className="rounded-xl px-4 py-2.5 text-sm text-slate-600 hover:bg-slate-100">Annuler</button>
            {!active && <button type="button" disabled={!configuration || busy} onClick={() => { void saveAsDefault() }} className="rounded-xl border border-blue-200 px-4 py-2.5 text-sm font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50">Enregistrer comme défaut</button>}
            <button type="button" disabled={!configuration || busy} onClick={() => { void submit() }} className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50">{busy ? 'Validation…' : active ? 'Mettre à jour' : 'Démarrer Shadow'}</button>
          </div>
        </footer>
      </div>
    </div>
  )
}

function SectionTitle({ number, title, description }: { number: string; title: string; description: string }) {
  return <div className="flex items-start gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">{number}</span><div><h3 className="font-semibold text-slate-950">{title}</h3><p className="text-xs text-slate-500">{description}</p></div></div>
}

function Field({ label, value, onChange, rows, placeholder }: { label: string; value: string; onChange: (value: string) => void; rows?: number; placeholder?: string }) {
  const className = 'mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none placeholder:text-slate-300 focus:border-blue-400 focus:ring-2 focus:ring-blue-100'
  return <label className="block text-xs font-medium text-slate-600">{label}{rows
    ? <textarea rows={rows} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} className={className} />
    : <input value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} className={className} />}</label>
}
