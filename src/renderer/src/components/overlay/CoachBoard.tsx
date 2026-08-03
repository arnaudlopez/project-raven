import { CoachCard } from './CoachCard'
import type { ShadowCoachBoard } from '../../types/global'

export function CoachBoard({ board, onUpdate }: { board: ShadowCoachBoard; onUpdate: (action: { id: string; pinned?: boolean; ignored?: boolean }) => void }) {
  if (board.cards.length === 0) return null
  return (
    <section className="space-y-3" aria-label="Conseils de réunion">
      <div className="rounded-xl border border-white/10 bg-white/[0.045] px-4 py-3">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-[0.14em] text-white/70">Coach</span>
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-white/65">
              {board.cards.length} recommandation{board.cards.length > 1 ? 's' : ''}
            </span>
          </div>
          <span className="text-[11px] text-white/35">Actualisé à l’instant</span>
        </div>
        {board.topic && (
          <p className="mt-2 whitespace-normal break-words text-sm font-medium leading-5 text-white/90">
            {board.topic}
          </p>
        )}
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] gap-3">
        {board.cards.map((card, index) => (
          <div
            key={card.id}
            className={board.cards.length % 2 === 1 && index === board.cards.length - 1 ? 'col-span-full' : ''}
          >
            <CoachCard
              card={card}
              onPin={() => onUpdate({ id: card.id, pinned: !card.pinned })}
              onIgnore={() => onUpdate({ id: card.id, ignored: true })}
            />
          </div>
        ))}
      </div>
    </section>
  )
}
