import { describe, expect, it } from 'vitest'
import { CoachBoardStore } from '../realtime/coachBoardStore'
import type { CoachFrame } from '../realtime/coachTypes'

const frame = (generation: number, cards: CoachFrame['cards']): CoachFrame => ({
  version: 1,
  turnId: `turn-${generation}`,
  generation,
  topic: 'Sujet',
  sourceHint: 'overlap',
  createdAt: '2026-08-02T20:00:00.000Z',
  cards,
})

const card = (id: string, type: 'SAY_NOW' | 'ASK' | 'WATCH', priority: number, expiresAt = '2026-08-02T20:02:00.000Z') => ({
  id, type, title: id, body: `body-${id}`, rationale: '', priority, confidence: 0.8,
  status: 'active' as const, expiresAt,
})

describe('CoachBoardStore', () => {
  it('coexists, updates stable ids, sorts by priority and rejects stale generations', () => {
    const store = new CoachBoardStore(() => Date.parse('2026-08-02T20:00:30.000Z'))
    store.applyFrame(frame(2, [card('say', 'SAY_NOW', 90), card('ask', 'ASK', 70), card('watch', 'WATCH', 80)]))
    expect(store.getSnapshot().cards.map((item) => item.type)).toEqual(['SAY_NOW', 'WATCH', 'ASK'])
    store.applyFrame(frame(3, [{ ...card('ask', 'ASK', 95), body: 'updated' }]))
    expect(store.getSnapshot().cards.find((item) => item.id === 'ask')?.body).toBe('updated')
    expect(store.getSnapshot().cards.find((item) => item.id === 'say')).toBeUndefined()
    expect(store.getSnapshot().cards.find((item) => item.id === 'watch')).toBeUndefined()
    store.applyFrame(frame(1, [{ ...card('say', 'SAY_NOW', 100), body: 'stale' }]))
    expect(store.getSnapshot().cards.find((item) => item.id === 'say')?.body).not.toBe('stale')
  })

  it('expires unpinned cards and supports pin and ignore', () => {
    let now = Date.parse('2026-08-02T20:00:00.000Z')
    const store = new CoachBoardStore(() => now)
    store.applyFrame(frame(1, [card('keep', 'WATCH', 50, '2026-08-02T20:00:10.000Z'), card('hide', 'ASK', 60)]))
    store.setPinned('keep', true)
    store.setIgnored('hide', true)
    store.applyFrame(frame(2, [card('replacement', 'ASK', 80)]))
    expect(store.getSnapshot().cards.map((item) => item.id)).toEqual(['keep', 'replacement'])
    now += 20_000
    expect(store.getSnapshot().cards.map((item) => item.id)).toEqual(['keep', 'replacement'])
  })
})
