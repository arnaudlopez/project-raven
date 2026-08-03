import type { CoachCardType } from '../meeting/types'

export type CoachCardStatus = 'active' | 'resolved' | 'removed'

export interface CoachCard {
  id: string
  type: CoachCardType
  title: string
  body: string
  rationale: string
  priority: number
  confidence: number
  status: CoachCardStatus
  expiresAt: string
  pinned?: boolean
  ignored?: boolean
}

export interface CoachFrame {
  version: 1
  turnId: string
  generation: number
  topic: string
  sourceHint: 'mic' | 'system' | 'overlap' | 'unknown'
  createdAt: string
  cards: CoachCard[]
}

export const COACH_FRAME_TOOL = {
  type: 'function' as const,
  name: 'publish_coach_frame',
  description: 'Publie un instantané hors conversation des conseils privés à afficher. Met à jour les cartes par identifiant stable.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['version', 'turnId', 'generation', 'topic', 'sourceHint', 'createdAt', 'cards'],
    properties: {
      version: { type: 'integer', enum: [1] },
      turnId: { type: 'string' },
      generation: { type: 'integer', minimum: 0 },
      topic: { type: 'string' },
      sourceHint: { type: 'string', enum: ['mic', 'system', 'overlap', 'unknown'] },
      createdAt: { type: 'string', description: 'Date ISO 8601.' },
      cards: {
        type: 'array',
        maxItems: 7,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'type', 'title', 'body', 'rationale', 'priority', 'confidence', 'status', 'expiresAt'],
          properties: {
            id: { type: 'string', description: 'Identifiant sémantique stable, réutilisé pour mettre à jour la même carte.' },
            type: { type: 'string', enum: ['SAY_NOW', 'ASK', 'WATCH'] },
            title: { type: 'string' },
            body: { type: 'string' },
            rationale: { type: 'string' },
            priority: { type: 'integer', minimum: 0, maximum: 100 },
            confidence: { type: 'number', minimum: 0, maximum: 1 },
            status: { type: 'string', enum: ['active', 'resolved', 'removed'] },
            expiresAt: { type: 'string', description: 'Date ISO 8601 future.' },
          },
        },
      },
    },
  },
}

export function parseCoachFrame(
  value: unknown,
  expected: { turnId: string; generation: number },
): CoachFrame | null {
  if (!isRecord(value) || value.version !== 1) return null
  if (value.turnId !== expected.turnId || value.generation !== expected.generation) return null
  if (!Array.isArray(value.cards) || value.cards.length > 7) return null
  const createdAt = validDate(value.createdAt)
  if (!createdAt) return null
  const sourceHint = enumValue(value.sourceHint, ['mic', 'system', 'overlap', 'unknown'] as const)
  if (!sourceHint) return null
  const cards: CoachCard[] = []
  for (const candidate of value.cards) {
    if (!isRecord(candidate)) return null
    const type = enumValue(candidate.type, ['SAY_NOW', 'ASK', 'WATCH'] as const)
    const status = enumValue(candidate.status, ['active', 'resolved', 'removed'] as const)
    const expiresAt = validDate(candidate.expiresAt)
    const id = boundedText(candidate.id, 120)
    const title = boundedText(candidate.title, 240)
    const body = boundedText(candidate.body, 1_200)
    if (!type || !status || !expiresAt || !id || !title || !body) return null
    if (!integerBetween(candidate.priority, 0, 100) || !numberBetween(candidate.confidence, 0, 1)) return null
    cards.push({
      id,
      type,
      title,
      body,
      rationale: boundedText(candidate.rationale, 1_000) ?? '',
      priority: candidate.priority,
      confidence: candidate.confidence,
      status,
      expiresAt,
    })
  }
  return {
    version: 1,
    turnId: expected.turnId,
    generation: expected.generation,
    topic: boundedText(value.topic, 500) ?? '',
    sourceHint,
    createdAt,
    cards,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function boundedText(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null
}

function validDate(value: unknown): string | null {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return null
  return value
}

function enumValue<const T extends readonly string[]>(value: unknown, values: T): T[number] | null {
  return typeof value === 'string' && values.includes(value) ? value as T[number] : null
}

function integerBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

function numberBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}
