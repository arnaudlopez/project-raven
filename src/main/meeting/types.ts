export const MEETING_BRIEF_VERSION = 2 as const

export const COACH_CARD_TYPES = ['SAY_NOW', 'ANSWER', 'ASK', 'STEER', 'WATCH', 'CONTEXT', 'NEXT'] as const
export type CoachCardType = typeof COACH_CARD_TYPES[number]

export interface CoachCardPolicy {
  id: string
  type: CoachCardType
  label: string
  enabled: boolean
  objective: string
  trigger: string
  instructions: string
  priority: number
  maxActive: number
  example: string
}

export interface ShadowProfile {
  version: 1
  id: string
  revision: number
  name: string
  mission: string
  style: string
  watchFor: string[]
  forbiddenBehaviors: string[]
  cardPolicies: CoachCardPolicy[]
  isDefault: boolean
  createdAt: string
  updatedAt: string
}

export interface IdentityProfile {
  role: string
  authority: string
  interests: string[]
  constraints: string[]
  tone: string
  forbiddenCommitments: string[]
}

export interface MeetingAgendaItem {
  id: string
  title: string
  expectedDecision: string
  status: 'pending' | 'active' | 'done' | 'skipped'
  timeBudgetMinutes?: number
}

export interface MeetingParticipant {
  id: string
  name: string
  role: string
  interests: string[]
}

export interface MeetingBrief {
  version: typeof MEETING_BRIEF_VERSION
  id: string
  revision: number
  narrative: string
  objective: string
  successDefinition: string
  expectedOutcomes: string[]
  identity: IdentityProfile
  agenda: MeetingAgendaItem[]
  participants: MeetingParticipant[]
  questions: {
    required: string[]
    preferred: string[]
    forbidden: string[]
    sensitive: string[]
  }
  context: {
    modeId: string | null
    vocabulary: string[]
    notes: string
  }
  display: {
    density: 'compact' | 'balanced' | 'detailed'
    enabledCardTypes: CoachCardType[]
    retentionSeconds: number
  }
  updatedAt: string
}

export function createDefaultMeetingBrief(now = new Date().toISOString()): MeetingBrief {
  return {
    version: MEETING_BRIEF_VERSION,
    id: 'default-generalist',
    revision: 1,
    narrative: 'Le copilote aide l’utilisateur à comprendre la situation, clarifier les attentes et faire progresser la réunion sans inventer de faits.',
    objective: 'Comprendre la situation et faire progresser la réunion vers un résultat explicite.',
    successDefinition: 'Les décisions, désaccords, questions ouvertes et prochaines actions sont clairs.',
    expectedOutcomes: [],
    identity: {
      role: 'Participant',
      authority: 'Ne prendre aucun engagement au-delà de mon mandat.',
      interests: [],
      constraints: [],
      tone: 'Clair, naturel et concis',
      forbiddenCommitments: [],
    },
    agenda: [],
    participants: [],
    questions: { required: [], preferred: [], forbidden: [], sensitive: [] },
    context: { modeId: null, vocabulary: [], notes: '' },
    display: {
      density: 'balanced',
      enabledCardTypes: ['SAY_NOW', 'ANSWER', 'ASK', 'WATCH', 'CONTEXT', 'NEXT'],
      retentionSeconds: 90,
    },
    updatedAt: now,
  }
}
