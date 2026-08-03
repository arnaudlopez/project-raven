import type {
  OobResponseRequest,
  RealtimeServerEvent,
} from './openAIRealtimeClient'
import { COACH_FRAME_TOOL, parseCoachFrame, type CoachFrame } from './coachTypes'

interface OrchestratorClient {
  onEvent(listener: (event: RealtimeServerEvent) => void): () => void
  createOobResponse(request: OobResponseRequest): string
  cancelResponse(responseId: string): void
}

interface ActiveResponse {
  lane: 'ghost_reply' | 'coach_frame'
  turnId: string
  generation: number
  firstDeltaAt: number | null
  text: string
  functionArguments: string
  coachPublished: boolean
}

export interface GhostReplyDelta {
  responseId: string
  turnId: string
  generation: number
  delta: string
  text: string
  firstDelta: boolean
}

export interface ShadowResponseMetric {
  lane: 'ghost_reply' | 'coach_frame'
  responseId: string
  turnId: string
  generation: number
  firstDeltaAt: number | null
  doneAt: number
  status?: string
  usage?: unknown
}

export interface ShadowOrchestratorOptions {
  now?: () => number
  buildGhostInstructions?: (turnId: string, generation: number) => string
  buildCoachInstructions?: (turnId: string, generation: number) => Promise<string> | string
  onGhostReplyDelta?: (delta: GhostReplyDelta) => void
  onCoachFrame?: (frame: CoachFrame) => void
  onMetric?: (metric: ShadowResponseMetric) => void
}

const GHOST_INSTRUCTIONS = 'Réponds à la place de l’utilisateur. Donne uniquement la formulation prononçable maintenant, à la première personne, sans commentaire méta.'

export class ShadowOrchestrator {
  private readonly now: () => number
  private readonly onGhostReplyDelta?: (delta: GhostReplyDelta) => void
  private readonly onCoachFrame?: (frame: CoachFrame) => void
  private readonly onMetric?: (metric: ShadowResponseMetric) => void
  private readonly buildGhostInstructions: (turnId: string, generation: number) => string
  private readonly buildCoachInstructions: (turnId: string, generation: number) => Promise<string> | string
  private unsubscribe: (() => void) | null = null
  private generation = 0
  private pendingTurnIds = new Set<string>()
  private activeResponses = new Map<string, ActiveResponse>()
  private ghostBegunGenerations = new Set<number>()
  private invalidGhostGenerations = new Set<number>()
  private pendingCoachFrames = new Map<number, CoachFrame>()

  constructor(
    private readonly client: OrchestratorClient,
    options: ShadowOrchestratorOptions = {},
  ) {
    this.now = options.now ?? Date.now
    this.onGhostReplyDelta = options.onGhostReplyDelta
    this.onCoachFrame = options.onCoachFrame
    this.onMetric = options.onMetric
    this.buildGhostInstructions = options.buildGhostInstructions ?? (() => GHOST_INSTRUCTIONS)
    this.buildCoachInstructions = options.buildCoachInstructions ?? (() => COACH_INSTRUCTIONS)
  }

  start(): void {
    if (this.unsubscribe) return
    this.unsubscribe = this.client.onEvent((event) => this.handleEvent(event))
  }

  stop(): void {
    this.cancelActiveResponses()
    this.unsubscribe?.()
    this.unsubscribe = null
    this.pendingTurnIds.clear()
    this.ghostBegunGenerations.clear()
    this.invalidGhostGenerations.clear()
    this.pendingCoachFrames.clear()
  }

  getNextGeneration(): number {
    return this.generation + 1
  }

  private handleEvent(event: RealtimeServerEvent): void {
    if (event.type === 'input_audio_buffer.speech_started') {
      // A half-written phrase to say now becomes misleading once somebody
      // starts speaking again. Structured coaching is different: it remains
      // useful and must be allowed to finish so the board can receive an
      // update instead of going silent during a lively exchange.
      this.invalidGhostGenerations.add(this.generation)
      this.cancelGhostResponses()
      this.settleGhostGeneration(this.generation)
      return
    }

    if (event.type === 'input_audio_buffer.committed') {
      const itemId = stringField(event, 'item_id')
      if (itemId) this.pendingTurnIds.add(itemId)
      return
    }

    if (event.type === 'conversation.item.done') {
      const item = objectField(event, 'item')
      const itemId = item ? stringField(item, 'id') : stringField(event, 'item_id')
      if (!itemId || !this.pendingTurnIds.delete(itemId)) return
      void this.beginResponses(itemId)
      return
    }

    if (event.type === 'response.created') {
      const response = objectField(event, 'response')
      if (!response) return
      const responseId = stringField(response, 'id')
      const metadata = objectField(response, 'metadata')
      const lane = metadata ? stringField(metadata, 'lane') : null
      const turnId = metadata ? stringField(metadata, 'turn_id') : null
      const generation = metadata ? Number(stringField(metadata, 'generation')) : NaN
      if (!responseId || (lane !== 'ghost_reply' && lane !== 'coach_frame') || !turnId || !Number.isSafeInteger(generation)) return
      if (lane === 'ghost_reply' && (generation !== this.generation || this.invalidGhostGenerations.has(generation))) {
        this.client.cancelResponse(responseId)
        this.settleGhostGeneration(generation)
        return
      }
      if (generation > this.generation) {
        this.client.cancelResponse(responseId)
        return
      }
      this.activeResponses.set(responseId, {
        lane,
        turnId,
        generation,
        firstDeltaAt: null,
        text: '',
        functionArguments: '',
        coachPublished: false,
      })
      return
    }

    if (event.type === 'response.function_call_arguments.delta') {
      const responseId = stringField(event, 'response_id')
      const delta = stringField(event, 'delta')
      if (!responseId || delta === null) return
      const active = this.activeResponses.get(responseId)
      if (!active || active.lane !== 'coach_frame') return
      active.functionArguments += delta
      return
    }

    if (event.type === 'response.function_call_arguments.done') {
      const responseId = stringField(event, 'response_id')
      if (!responseId) return
      const active = this.activeResponses.get(responseId)
      if (!active || active.lane !== 'coach_frame') return
      this.publishCoachFrame(active, stringField(event, 'arguments') ?? active.functionArguments)
      return
    }

    if (event.type === 'response.output_item.done') {
      const responseId = stringField(event, 'response_id')
      const item = objectField(event, 'item')
      if (!responseId || !item || stringField(item, 'type') !== 'function_call') return
      const active = this.activeResponses.get(responseId)
      if (!active || active.lane !== 'coach_frame') return
      if (stringField(item, 'name') !== COACH_FRAME_TOOL.name) return
      this.publishCoachFrame(active, stringField(item, 'arguments') ?? active.functionArguments)
      return
    }

    if (event.type === 'response.output_text.delta') {
      const responseId = stringField(event, 'response_id')
      const text = stringField(event, 'delta')
      if (!responseId || text === null) return
      const active = this.activeResponses.get(responseId)
      if (!active || active.generation !== this.generation || active.lane !== 'ghost_reply') return
      const firstDelta = active.firstDeltaAt === null
      if (firstDelta) active.firstDeltaAt = this.now()
      active.text += text
      this.onGhostReplyDelta?.({
        responseId,
        turnId: active.turnId,
        generation: active.generation,
        delta: text,
        text: active.text,
        firstDelta,
      })
      if (firstDelta) {
        this.ghostBegunGenerations.add(active.generation)
        this.flushCoachFrame(active.generation)
      }
      return
    }

    if (event.type === 'response.done') {
      const response = objectField(event, 'response')
      const responseId = response ? stringField(response, 'id') : stringField(event, 'response_id')
      if (!responseId) return
      const active = this.activeResponses.get(responseId)
      if (!active) return
      if (active.lane === 'coach_frame' && response) {
        const output = Array.isArray(response.output) ? response.output : []
        const call = output.find((item) => objectFieldValue(item, 'type') === 'function_call' && objectFieldValue(item, 'name') === COACH_FRAME_TOOL.name)
        const argumentsJson = objectFieldValue(call, 'arguments')
        if (argumentsJson) this.publishCoachFrame(active, argumentsJson)
      }
      if (active.lane === 'ghost_reply' && !this.ghostBegunGenerations.has(active.generation)) {
        this.settleGhostGeneration(active.generation)
      }
      this.activeResponses.delete(responseId)
      if (active.lane === 'coach_frame' && !this.pendingCoachFrames.has(active.generation)) {
        this.ghostBegunGenerations.delete(active.generation)
        this.invalidGhostGenerations.delete(active.generation)
      }
      this.onMetric?.({
        lane: active.lane,
        responseId,
        turnId: active.turnId,
        generation: active.generation,
        firstDeltaAt: active.firstDeltaAt,
        doneAt: this.now(),
        status: response ? stringField(response, 'status') ?? undefined : undefined,
        usage: response?.usage,
      })
    }
  }

  private async beginResponses(turnId: string): Promise<void> {
    // Preserve in-flight coach frames. They are incremental updates and the
    // CoachBoardStore already rejects a frame that arrives after a newer one.
    // Only the short ghost phrase is superseded by a new completed turn.
    this.invalidGhostGenerations.add(this.generation)
    this.cancelGhostResponses()
    this.settleGhostGeneration(this.generation)
    this.generation++
    const generation = this.generation
    this.client.createOobResponse({
      lane: 'ghost_reply',
      turnId,
      generation,
      instructions: this.buildGhostInstructions(turnId, generation),
      maxOutputTokens: 160,
      reasoningEffort: 'low',
    })
    try {
      const instructions = await this.buildCoachInstructions(turnId, generation)
      if (!this.unsubscribe) return
      this.client.createOobResponse({
        lane: 'coach_frame',
        turnId,
        generation,
        instructions,
        maxOutputTokens: 900,
        reasoningEffort: 'low',
        tool: COACH_FRAME_TOOL,
        toolChoice: 'required',
      })
    } catch {
      // Knowledge enrichment is best-effort. The low-latency ghost reply
      // remains useful and must not be cancelled by a RAG failure.
    }
  }

  private publishCoachFrame(active: ActiveResponse, argumentsJson: string): void {
    if (active.coachPublished || !argumentsJson.trim()) return
    try {
      const frame = parseCoachFrame(JSON.parse(argumentsJson) as unknown, {
        turnId: active.turnId,
        generation: active.generation,
      })
      if (frame) {
        active.coachPublished = true
        this.pendingCoachFrames.set(frame.generation, frame)
        if (this.ghostBegunGenerations.has(frame.generation)) this.flushCoachFrame(frame.generation)
      }
    } catch {
      // Invalid tool output is untrusted model data; fail closed.
    }
  }

  private cancelActiveResponses(): void {
    for (const responseId of this.activeResponses.keys()) {
      this.client.cancelResponse(responseId)
    }
    this.activeResponses.clear()
    this.pendingCoachFrames.clear()
    this.ghostBegunGenerations.clear()
    this.invalidGhostGenerations.clear()
  }

  private cancelGhostResponses(): void {
    for (const [responseId, active] of this.activeResponses) {
      if (active.lane !== 'ghost_reply') continue
      this.client.cancelResponse(responseId)
      this.activeResponses.delete(responseId)
      this.settleGhostGeneration(active.generation)
    }
  }

  private settleGhostGeneration(generation: number): void {
    if (generation < 1) return
    this.ghostBegunGenerations.add(generation)
    this.flushCoachFrame(generation)
  }

  private flushCoachFrame(generation: number): void {
    const frame = this.pendingCoachFrames.get(generation)
    if (!frame) return
    this.pendingCoachFrames.delete(generation)
    this.ghostBegunGenerations.delete(generation)
    this.invalidGhostGenerations.delete(generation)
    this.onCoachFrame?.(frame)
  }
}

const COACH_INSTRUCTIONS = `Analyse le dernier tour pour le copilote privé. Appelle obligatoirement publish_coach_frame. La frame est le snapshot complet du tableau actuel : inclus toute carte encore utile et omets ou marque removed ce qui est obsolète. Produis au plus sept cartes utiles, sans répétition. Réutilise exactement le même identifiant sémantique pour une même recommandation. SAY_NOW est une formulation prononçable, ASK une question, WATCH un risque, une contradiction, un engagement ou un point à surveiller. N'émets aucun texte hors de l'appel de fonction.`

function objectField(value: object, key: string): Record<string, unknown> | null {
  const field = (value as Record<string, unknown>)[key]
  return field && typeof field === 'object' && !Array.isArray(field)
    ? field as Record<string, unknown>
    : null
}

function stringField(value: object, key: string): string | null {
  const field = (value as Record<string, unknown>)[key]
  return typeof field === 'string' ? field : null
}

function objectFieldValue(value: unknown, key: string): string | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? stringField(value, key)
    : null
}
