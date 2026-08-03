import { EyeOff, Pin } from 'lucide-react'
import type { ShadowCoachCard } from '../../types/global'

const accents = {
  SAY_NOW: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200',
  ASK: 'border-blue-400/40 bg-blue-400/10 text-blue-200',
  WATCH: 'border-amber-400/40 bg-amber-400/10 text-amber-200',
} as const

export function CoachCard({ card, onPin, onIgnore }: { card: ShadowCoachCard; onPin: () => void; onIgnore: () => void }) {
  return (
    <article className={`rounded-xl border p-3 ${accents[card.type]}`}>
      <div className="mb-1 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="text-[10px] font-bold tracking-wide opacity-70">{card.type.replace('_', ' ')}</span>
          <h3 className="truncate text-xs font-semibold text-white">{card.title}</h3>
        </div>
        <div className="flex shrink-0 gap-1">
          <button type="button" onClick={onPin} className={`rounded p-1 hover:bg-white/10 ${card.pinned ? 'text-white' : 'text-white/40'}`} title={card.pinned ? 'Détacher' : 'Épingler'}><Pin size={12} /></button>
          <button type="button" onClick={onIgnore} className="rounded p-1 text-white/40 hover:bg-white/10 hover:text-white" title="Ignorer"><EyeOff size={12} /></button>
        </div>
      </div>
      <p className="text-sm leading-snug text-white/90">{card.body}</p>
      {card.rationale && <p className="mt-1.5 text-[11px] leading-snug text-white/45">{card.rationale}</p>}
    </article>
  )
}
