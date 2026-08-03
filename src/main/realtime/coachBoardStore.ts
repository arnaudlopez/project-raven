import type { CoachCard, CoachFrame } from './coachTypes'

export interface CoachBoardSnapshot {
  generation: number
  turnId: string | null
  topic: string
  cards: CoachCard[]
}

export class CoachBoardStore {
  private readonly cards = new Map<string, CoachCard>()
  private generation = -1
  private turnId: string | null = null
  private topic = ''

  constructor(private readonly now: () => number = Date.now) {}

  applyFrame(frame: CoachFrame): CoachBoardSnapshot {
    if (frame.generation < this.generation) return this.getSnapshot()
    this.generation = frame.generation
    this.turnId = frame.turnId
    this.topic = frame.topic
    const incomingIds = new Set(
      frame.cards
        .filter((card) => card.status !== 'removed')
        .map((card) => card.id),
    )
    // A CoachFrame is the complete current recommendation set. Keep the old
    // board untouched while a response is in flight, then replace omitted
    // unpinned cards atomically when the update arrives. Pinned cards are an
    // explicit user choice and survive across frames.
    for (const [id, existing] of this.cards) {
      if (!existing.pinned && !incomingIds.has(id)) this.cards.delete(id)
    }
    for (const incoming of frame.cards) {
      const existing = this.cards.get(incoming.id)
      if (incoming.status === 'removed') {
        if (!existing?.pinned) this.cards.delete(incoming.id)
        continue
      }
      this.cards.set(incoming.id, {
        ...incoming,
        pinned: existing?.pinned ?? false,
        ignored: existing?.ignored ?? false,
      })
    }
    this.expire()
    return this.getSnapshot()
  }

  setPinned(id: string, pinned: boolean): CoachBoardSnapshot {
    const card = this.cards.get(id)
    if (card) this.cards.set(id, { ...card, pinned })
    return this.getSnapshot()
  }

  setIgnored(id: string, ignored: boolean): CoachBoardSnapshot {
    const card = this.cards.get(id)
    if (card) this.cards.set(id, { ...card, ignored })
    return this.getSnapshot()
  }

  clear(): CoachBoardSnapshot {
    this.cards.clear()
    this.generation = -1
    this.turnId = null
    this.topic = ''
    return this.getSnapshot()
  }

  expire(now = this.now()): CoachBoardSnapshot {
    for (const [id, card] of this.cards) {
      if (!card.pinned && Date.parse(card.expiresAt) <= now) this.cards.delete(id)
    }
    return this.getSnapshot()
  }

  getSnapshot(): CoachBoardSnapshot {
    this.expireWithoutSnapshot()
    return {
      generation: this.generation,
      turnId: this.turnId,
      topic: this.topic,
      cards: [...this.cards.values()]
        .filter((card) => !card.ignored)
        .sort((left, right) => Number(right.pinned) - Number(left.pinned) || right.priority - left.priority || left.id.localeCompare(right.id))
        .map((card) => ({ ...card })),
    }
  }

  private expireWithoutSnapshot(): void {
    const now = this.now()
    for (const [id, card] of this.cards) {
      if (!card.pinned && Date.parse(card.expiresAt) <= now) this.cards.delete(id)
    }
  }
}
