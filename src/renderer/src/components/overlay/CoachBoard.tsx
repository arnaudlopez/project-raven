import { CoachCard } from './CoachCard'
import type { ShadowCoachBoard } from '../../types/global'

export function CoachBoard({ board, onUpdate }: { board: ShadowCoachBoard; onUpdate: (action: { id: string; pinned?: boolean; ignored?: boolean }) => void }) {
  if (board.cards.length === 0) return null
  return (
    <section className="space-y-2" aria-label="Conseils de réunion">
      <div className="flex items-center justify-between px-1 text-[10px] uppercase tracking-wider text-white/35">
        <span>CoachBoard</span>
        <span className="max-w-[65%] truncate normal-case tracking-normal">{board.topic}</span>
      </div>
      {board.cards.map((card) => (
        <CoachCard
          key={card.id}
          card={card}
          onPin={() => onUpdate({ id: card.id, pinned: !card.pinned })}
          onIgnore={() => onUpdate({ id: card.id, ignored: true })}
        />
      ))}
    </section>
  )
}
