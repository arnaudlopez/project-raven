import { randomUUID } from 'crypto'
import { mkdir, open, readFile, rename } from 'fs/promises'
import { dirname, join } from 'path'
import { app } from 'electron'
import { COACH_CARD_TYPES, type CoachCardPolicy, type CoachCardType, type ShadowProfile } from './types'

const DEFAULT_POLICIES: ReadonlyArray<Omit<CoachCardPolicy, 'id'>> = [
  { type: 'SAY_NOW', label: 'À dire', enabled: true, objective: 'Fournir une formulation courte immédiatement prononçable par l’utilisateur.', trigger: 'Une réponse, clarification ou prise de position utile est possible maintenant.', instructions: 'Écris à la première personne, sans commentaire méta.', priority: 90, maxActive: 1, example: 'Je propose que nous clarifiions d’abord le résultat attendu.' },
  { type: 'ANSWER', label: 'Réponse', enabled: true, objective: 'Préparer une réponse factuelle et prudente à une question ou objection entendue.', trigger: 'Un interlocuteur pose une question ou formule une objection.', instructions: 'Distingue les faits entendus des hypothèses et réserves.', priority: 85, maxActive: 1, example: 'Oui pour le principe, sous réserve de valider la disponibilité de l’équipe.' },
  { type: 'ASK', label: 'Question', enabled: true, objective: 'Faire émerger le besoin, les critères de succès, les contraintes et la décision.', trigger: 'Une information décisive manque ou reste ambiguë.', instructions: 'Propose une question unique, naturelle et non suggestive.', priority: 80, maxActive: 2, example: 'Quel résultat vous permettrait de considérer cette mission comme réussie ?' },
  { type: 'STEER', label: 'Orientation', enabled: false, objective: 'Proposer une transition ou une clôture lorsque la discussion stagne.', trigger: 'Le sujet dérive, boucle ou n’aboutit pas.', instructions: 'Formule une transition respectueuse et concrète.', priority: 55, maxActive: 1, example: 'Si ce point est clair, je vous propose de passer aux responsabilités de chacun.' },
  { type: 'WATCH', label: 'Vigilance', enabled: true, objective: 'Signaler un risque, une contradiction, une ambiguïté ou un engagement hors mandat.', trigger: 'Un risque concret apparaît dans ce qui vient d’être entendu.', instructions: 'Explique le risque sans dramatiser et sans inventer.', priority: 95, maxActive: 1, example: 'Ne confirme pas ce délai avant d’avoir vérifié les disponibilités.' },
  { type: 'CONTEXT', label: 'Contexte', enabled: true, objective: 'Rappeler uniquement un fait vérifié provenant du brief ou d’une source RAG.', trigger: 'Un fait sourcé est directement utile à la discussion.', instructions: 'Mentionne la provenance ; n’affiche rien sans source.', priority: 60, maxActive: 1, example: 'Le brief indique qu’une décision est attendue avant vendredi.' },
  { type: 'NEXT', label: 'Prochaine étape', enabled: true, objective: 'Proposer la prochaine action utile pour faire avancer la réunion.', trigger: 'Une décision ou une transition opérationnelle devient possible.', instructions: 'Privilégie une action avec responsable ou résultat explicite.', priority: 70, maxActive: 1, example: 'Valider le périmètre, puis désigner le responsable du cadrage.' },
]

export interface ShadowProfileServiceOptions {
  filePath?: string
  now?: () => Date
}

export function createDefaultShadowProfile(now = new Date().toISOString()): ShadowProfile {
  return {
    version: 1,
    id: 'generalist-default',
    revision: 1,
    name: 'Copilote généraliste',
    mission: 'Aider l’utilisateur à comprendre, répondre, questionner et faire progresser la réunion sans inventer de faits.',
    style: 'Clair, naturel, concis et immédiatement actionnable.',
    watchFor: ['Critères de succès', 'Décisions', 'Questions ouvertes', 'Risques', 'Prochaines actions'],
    forbiddenBehaviors: ['Inventer un fait non entendu', 'Confondre les interlocuteurs', 'Prendre un engagement hors mandat'],
    cardPolicies: DEFAULT_POLICIES.map((policy) => ({ ...policy, id: `policy-${policy.type.toLowerCase()}` })),
    isDefault: true,
    createdAt: now,
    updatedAt: now,
  }
}

export class ShadowProfileService {
  private readonly filePath: string
  private readonly now: () => Date
  private current: ShadowProfile | null = null

  constructor(options: ShadowProfileServiceOptions = {}) {
    this.filePath = options.filePath ?? join(app.getPath('userData'), 'shadow-profile.json')
    this.now = options.now ?? (() => new Date())
  }

  async get(): Promise<ShadowProfile> {
    if (this.current) return structuredClone(this.current)
    try {
      this.current = normalizeShadowProfile(JSON.parse(await readFile(this.filePath, 'utf8')), this.now().toISOString())
    } catch {
      this.current = createDefaultShadowProfile(this.now().toISOString())
      await this.persist(this.current)
    }
    return structuredClone(this.current)
  }

  peek(): ShadowProfile {
    return structuredClone(this.current ?? createDefaultShadowProfile(this.now().toISOString()))
  }

  async save(input: unknown): Promise<ShadowProfile> {
    const previous = await this.get()
    const normalized = normalizeShadowProfile(input, this.now().toISOString())
    normalized.id = previous.id || normalized.id || randomUUID()
    normalized.revision = previous.revision + 1
    normalized.createdAt = previous.createdAt
    normalized.updatedAt = this.now().toISOString()
    await this.persist(normalized)
    this.current = normalized
    return structuredClone(normalized)
  }

  private async persist(profile: ShadowProfile): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true })
    const temporary = `${this.filePath}.${process.pid}.tmp`
    const handle = await open(temporary, 'w', 0o600)
    try {
      await handle.writeFile(`${JSON.stringify(profile, null, 2)}\n`, 'utf8')
      await handle.sync()
    } finally {
      await handle.close()
    }
    await rename(temporary, this.filePath)
  }
}

export function normalizeShadowProfile(input: unknown, now: string): ShadowProfile {
  const fallback = createDefaultShadowProfile(now)
  if (!isRecord(input)) return fallback
  const candidates = Array.isArray(input.cardPolicies) ? input.cardPolicies.filter(isRecord) : []
  const byType = new Map<CoachCardType, Record<string, unknown>>()
  for (const candidate of candidates) {
    if (typeof candidate.type === 'string' && COACH_CARD_TYPES.includes(candidate.type as CoachCardType)) {
      byType.set(candidate.type as CoachCardType, candidate)
    }
  }
  const cardPolicies = fallback.cardPolicies.map((defaultPolicy) => {
    const value = byType.get(defaultPolicy.type)
    if (!value) return defaultPolicy
    return {
      id: boundedText(value.id, defaultPolicy.id, 100),
      type: defaultPolicy.type,
      label: boundedText(value.label, defaultPolicy.label, 80),
      enabled: typeof value.enabled === 'boolean' ? value.enabled : defaultPolicy.enabled,
      objective: boundedText(value.objective, defaultPolicy.objective, 1_000),
      trigger: boundedText(value.trigger, defaultPolicy.trigger, 1_000),
      instructions: boundedText(value.instructions, defaultPolicy.instructions, 1_000),
      priority: integer(value.priority, defaultPolicy.priority, 0, 100),
      maxActive: integer(value.maxActive, defaultPolicy.maxActive, 0, 7),
      example: boundedText(value.example, defaultPolicy.example, 1_000),
    }
  })
  return {
    version: 1,
    id: boundedText(input.id, fallback.id, 100),
    revision: integer(input.revision, fallback.revision, 1, Number.MAX_SAFE_INTEGER),
    name: boundedText(input.name, fallback.name, 120),
    mission: boundedText(input.mission, fallback.mission, 2_000),
    style: boundedText(input.style, fallback.style, 1_000),
    watchFor: stringArray(input.watchFor),
    forbiddenBehaviors: stringArray(input.forbiddenBehaviors),
    cardPolicies,
    isDefault: typeof input.isDefault === 'boolean' ? input.isDefault : fallback.isDefault,
    createdAt: isoDate(input.createdAt, now),
    updatedAt: isoDate(input.updatedAt, now),
  }
}

export function compileCardPolicyInstructions(profile: ShadowProfile): string {
  const active = profile.cardPolicies.filter((policy) => policy.enabled && policy.maxActive > 0)
  return [
    `MISSION DU COPILOTE: ${profile.mission}`,
    `STYLE: ${profile.style}`,
    `POINTS À SURVEILLER: ${profile.watchFor.join(' | ') || 'aucun'}`,
    `COMPORTEMENTS INTERDITS: ${profile.forbiddenBehaviors.join(' | ') || 'aucun'}`,
    'POLITIQUES DE CARTES ACTIVES:',
    ...active.map((policy) => [
      `- ${policy.type} (${policy.label}); priorité=${policy.priority}; maximum=${policy.maxActive}`,
      `  objectif=${policy.objective}`,
      `  déclencheur=${policy.trigger}`,
      `  instructions=${policy.instructions}`,
      `  exemple=${policy.example}`,
    ].join('\n')),
    `TYPES DÉSACTIVÉS: ${profile.cardPolicies.filter((policy) => !policy.enabled || policy.maxActive === 0).map((policy) => policy.type).join(', ') || 'aucun'}`,
  ].join('\n')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function boundedText(value: unknown, fallback: string, max: number): string {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : fallback
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string').map((item) => item.trim().slice(0, 1_000)).filter(Boolean).slice(0, 50)
    : []
}

function integer(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isSafeInteger(value) ? Math.min(max, Math.max(min, value)) : fallback
}

function isoDate(value: unknown, fallback: string): string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : fallback
}
