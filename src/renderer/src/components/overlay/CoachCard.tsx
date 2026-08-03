import { ArrowRight, Compass, EyeOff, Info, MessageCircleQuestion, MessageSquareReply, MessageSquareText, Pin, ShieldAlert } from 'lucide-react'
import type { ShadowCoachCard } from '../../types/global'

const accents = {
  SAY_NOW: {
    card: 'border-emerald-300/35 bg-emerald-400/[0.10]',
    badge: 'bg-emerald-300/15 text-emerald-100 ring-emerald-300/25',
    label: 'À dire',
    Icon: MessageSquareText,
  },
  ANSWER: {
    card: 'border-cyan-300/35 bg-cyan-400/[0.10]',
    badge: 'bg-cyan-300/15 text-cyan-100 ring-cyan-300/25',
    label: 'Réponse',
    Icon: MessageSquareReply,
  },
  ASK: {
    card: 'border-blue-300/35 bg-blue-400/[0.10]',
    badge: 'bg-blue-300/15 text-blue-100 ring-blue-300/25',
    label: 'Question',
    Icon: MessageCircleQuestion,
  },
  WATCH: {
    card: 'border-amber-300/35 bg-amber-400/[0.10]',
    badge: 'bg-amber-300/15 text-amber-100 ring-amber-300/25',
    label: 'Vigilance',
    Icon: ShieldAlert,
  },
  STEER: {
    card: 'border-violet-300/35 bg-violet-400/[0.10]',
    badge: 'bg-violet-300/15 text-violet-100 ring-violet-300/25',
    label: 'Orientation',
    Icon: Compass,
  },
  CONTEXT: {
    card: 'border-slate-300/35 bg-slate-400/[0.10]',
    badge: 'bg-slate-300/15 text-slate-100 ring-slate-300/25',
    label: 'Contexte',
    Icon: Info,
  },
  NEXT: {
    card: 'border-fuchsia-300/35 bg-fuchsia-400/[0.10]',
    badge: 'bg-fuchsia-300/15 text-fuchsia-100 ring-fuchsia-300/25',
    label: 'Prochaine étape',
    Icon: ArrowRight,
  },
} as const

export function CoachCard({ card, onPin, onIgnore }: { card: ShadowCoachCard; onPin: () => void; onIgnore: () => void }) {
  const accent = accents[card.type]
  const TypeIcon = accent.Icon
  return (
    <article className={`flex h-full min-w-0 flex-col rounded-2xl border p-4 shadow-sm shadow-black/10 ${accent.card}`}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] ring-1 ${accent.badge}`}>
              <TypeIcon size={13} aria-hidden="true" />
              {accent.label}
            </span>
            <span className="rounded-full bg-black/15 px-2 py-1 text-[10px] font-medium tabular-nums text-white/55">
              Priorité {card.priority}
            </span>
          </div>
          <h3 className="whitespace-normal break-words text-[15px] font-semibold leading-5 text-white">
            {card.title}
          </h3>
        </div>
        <div className="flex shrink-0 gap-1.5">
          <button type="button" onClick={onPin} className={`flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white/10 ${card.pinned ? 'bg-white/10 text-white' : 'text-white/45'}`} title={card.pinned ? 'Détacher' : 'Épingler'} aria-label={card.pinned ? 'Détacher la recommandation' : 'Épingler la recommandation'}><Pin size={14} /></button>
          <button type="button" onClick={onIgnore} className="flex h-7 w-7 items-center justify-center rounded-lg text-white/45 hover:bg-white/10 hover:text-white" title="Ignorer" aria-label="Ignorer la recommandation"><EyeOff size={14} /></button>
        </div>
      </div>
      <p className="whitespace-pre-wrap break-words text-[14px] leading-6 text-white/95">{card.body}</p>
      {card.rationale && (
        <div className="mt-auto pt-3">
          <div className="border-t border-white/10 pt-3">
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-white/40">Pourquoi</p>
            <p className="whitespace-pre-wrap break-words text-[12px] leading-[1.55] text-white/60">{card.rationale}</p>
          </div>
        </div>
      )}
    </article>
  )
}
