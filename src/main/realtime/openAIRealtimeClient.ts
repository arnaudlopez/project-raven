import WebSocket, { type ClientOptions, type RawData } from 'ws'

export const OPENAI_REALTIME_MODEL = 'gpt-realtime-2.1'
export const OPENAI_REALTIME_URL = `wss://api.openai.com/v1/realtime?model=${OPENAI_REALTIME_MODEL}`

export type RealtimeConnectionState = 'idle' | 'connecting' | 'connected' | 'suspended' | 'error'

export interface RealtimeServerEvent {
  type: string
  [key: string]: unknown
}

interface RealtimeSocket {
  readyState: number
  bufferedAmount: number
  send(data: string): void
  close(code?: number, reason?: string): void
  on(event: 'open', listener: () => void): this
  on(event: 'message', listener: (data: RawData | string | Buffer) => void): this
  on(event: 'error', listener: (error: Error) => void): this
  on(event: 'close', listener: (code: number, reason: Buffer) => void): this
}

export interface OpenAIRealtimeClientOptions {
  socketFactory?: (url: string, options: ClientOptions) => RealtimeSocket
  maxBufferedBytes?: number
  connectTimeoutMs?: number
  now?: () => number
}

export interface RealtimeDiagnostics {
  state: RealtimeConnectionState
  audioChunksSent: number
  audioChunksDropped: number
  eventsReceived: number
  protocolErrors: number
  connectedAt: number | null
  connectionsOpened: number
}

export interface OobResponseRequest {
  lane: 'ghost_reply' | 'coach_frame'
  turnId: string
  generation: number
  instructions: string
  maxOutputTokens?: number
  reasoningEffort?: 'minimal' | 'low' | 'medium'
  tool?: {
    type: 'function'
    name: string
    description: string
    parameters: Record<string, unknown>
  }
  toolChoice?: 'auto' | 'required' | 'none'
}

type EventListener = (event: RealtimeServerEvent) => void
type StateListener = (state: RealtimeConnectionState, error?: string) => void

export class OpenAIRealtimeClient {
  private readonly socketFactory: (url: string, options: ClientOptions) => RealtimeSocket
  private readonly maxBufferedBytes: number
  private readonly connectTimeoutMs: number
  private readonly now: () => number
  private socket: RealtimeSocket | null = null
  private state: RealtimeConnectionState = 'idle'
  private eventListeners = new Set<EventListener>()
  private stateListeners = new Set<StateListener>()
  private instructionUpdatePending = false
  private diagnostics: RealtimeDiagnostics = {
    state: 'idle',
    audioChunksSent: 0,
    audioChunksDropped: 0,
    eventsReceived: 0,
    protocolErrors: 0,
    connectedAt: null,
    connectionsOpened: 0,
  }

  constructor(options: OpenAIRealtimeClientOptions = {}) {
    this.socketFactory = options.socketFactory
      ?? ((url, socketOptions) => new WebSocket(url, socketOptions))
    this.maxBufferedBytes = options.maxBufferedBytes ?? 1_000_000
    this.connectTimeoutMs = options.connectTimeoutMs ?? 10_000
    this.now = options.now ?? Date.now
  }

  connect(args: { apiKey: string; instructions: string }): Promise<void> {
    if (!args.apiKey.trim()) return Promise.reject(new Error('Une clé OpenAI est requise pour le Mode Shadow.'))
    if (this.socket) return Promise.reject(new Error('Realtime client is already active'))

    this.setState('connecting')
    const socket = this.socketFactory(OPENAI_REALTIME_URL, {
      headers: { Authorization: `Bearer ${args.apiKey}` },
    })
    this.socket = socket

    return new Promise<void>((resolve, reject) => {
      let settled = false
      const timeout = setTimeout(() => {
        if (settled) return
        settled = true
        this.setState('error', 'Realtime session configuration timed out')
        socket.close(1000, 'configuration timeout')
        reject(new Error('Realtime session configuration timed out'))
      }, this.connectTimeoutMs)

      const fail = (error: Error): void => {
        if (settled) return
        settled = true
        clearTimeout(timeout)
        this.setState('error', error.message)
        reject(error)
      }

      socket.on('open', () => {
        this.sendEvent({
          type: 'session.update',
          session: {
            type: 'realtime',
            model: OPENAI_REALTIME_MODEL,
            output_modalities: ['text'],
            reasoning: { effort: 'low' },
            audio: {
              input: {
                format: { type: 'audio/pcm', rate: 24000 },
                turn_detection: {
                  type: 'semantic_vad',
                  eagerness: 'high',
                  create_response: false,
                  interrupt_response: false,
                },
              },
            },
            instructions: args.instructions,
          },
        })
      })

      socket.on('message', (raw) => {
        let event: RealtimeServerEvent
        try {
          const text = typeof raw === 'string' ? raw : raw.toString()
          event = JSON.parse(text) as RealtimeServerEvent
        } catch {
          this.diagnostics.protocolErrors++
          return
        }
        this.diagnostics.eventsReceived++

        if (event.type === 'session.updated' && !settled) {
          settled = true
          clearTimeout(timeout)
          this.diagnostics.connectedAt = this.now()
          this.diagnostics.connectionsOpened++
          this.setState('connected')
          resolve()
        }

        if (event.type === 'response.output_audio.delta') {
          this.diagnostics.protocolErrors++
          this.setState('error', 'OpenAI returned forbidden audio output')
          socket.close(1008, 'audio output forbidden')
          return
        }

        for (const listener of this.eventListeners) listener(event)
      })

      socket.on('error', (error) => fail(error))
      socket.on('close', (code) => {
        clearTimeout(timeout)
        const isCurrentSocket = this.socket === socket
        if (isCurrentSocket) this.socket = null
        if (!settled) fail(new Error(`Realtime connection closed before ready (${code})`))
        else if (isCurrentSocket && this.state !== 'error') this.setState('idle')
      })
    })
  }

  disconnect(): void {
    const socket = this.socket
    this.socket = null
    if (socket) socket.close(1000, 'shadow disabled')
    this.setState('idle')
  }

  appendAudio(pcm24Khz: Buffer): boolean {
    const socket = this.socket
    if (!socket || socket.readyState !== WebSocket.OPEN || this.state === 'connecting' || this.state === 'error') {
      this.diagnostics.audioChunksDropped++
      return false
    }
    if (socket.bufferedAmount > this.maxBufferedBytes) {
      this.diagnostics.audioChunksDropped++
      this.setState('suspended', 'Realtime backpressure limit reached')
      return false
    }
    if (this.state === 'suspended') this.setState('connected')
    this.sendEvent({ type: 'input_audio_buffer.append', audio: pcm24Khz.toString('base64') })
    this.diagnostics.audioChunksSent++
    return true
  }

  commitAudio(): void {
    this.sendEvent({ type: 'input_audio_buffer.commit' })
  }

  createOobResponse(request: OobResponseRequest): string {
    const eventId = `coach-${request.lane}-${request.turnId}-${request.generation}`
    this.sendEvent({
      type: 'response.create',
      event_id: eventId,
      response: {
        conversation: 'none',
        metadata: {
          lane: request.lane,
          turn_id: request.turnId,
          generation: String(request.generation),
        },
        output_modalities: ['text'],
        reasoning: { effort: request.reasoningEffort ?? 'low' },
        max_output_tokens: request.maxOutputTokens ?? 160,
        instructions: request.instructions,
        ...(request.tool ? {
          tools: [request.tool],
          tool_choice: request.toolChoice ?? 'required',
        } : {}),
      },
    })
    return eventId
  }

  cancelResponse(responseId: string): void {
    if (!responseId) return
    this.sendEvent({ type: 'response.cancel', response_id: responseId })
  }

  updateInstructions(instructions: string): Promise<void> {
    const value = instructions.trim()
    if (!value) return Promise.reject(new Error('Les instructions Realtime ne peuvent pas être vides.'))
    if (this.instructionUpdatePending) return Promise.reject(new Error('Une mise à jour Realtime est déjà en attente.'))
    this.instructionUpdatePending = true
    const eventId = `session-update-${this.now()}-${Math.random().toString(36).slice(2, 9)}`
    return new Promise<void>((resolve, reject) => {
      let settled = false
      let timeout: ReturnType<typeof setTimeout> | null = null
      const finish = (error?: Error): void => {
        if (settled) return
        settled = true
        this.instructionUpdatePending = false
        if (timeout) clearTimeout(timeout)
        unsubscribe()
        if (error) reject(error)
        else resolve()
      }
      const unsubscribe = this.onEvent((event) => {
        if (event.type === 'session.updated') finish()
        if (event.type === 'error') {
          const details = event.error && typeof event.error === 'object' ? event.error as Record<string, unknown> : event
          if (details.event_id === eventId) {
            const message = typeof details.message === 'string' ? details.message : 'La mise à jour Realtime a été rejetée.'
            finish(new Error(message))
          }
        }
      })
      timeout = setTimeout(() => finish(new Error('La mise à jour Realtime n’a pas été acquittée.')), this.connectTimeoutMs)
      try {
        this.sendEvent({
          event_id: eventId,
          type: 'session.update',
          session: { instructions: value },
        })
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  onEvent(listener: EventListener): () => void {
    this.eventListeners.add(listener)
    return () => this.eventListeners.delete(listener)
  }

  onStateChanged(listener: StateListener): () => void {
    this.stateListeners.add(listener)
    return () => this.stateListeners.delete(listener)
  }

  getDiagnostics(): RealtimeDiagnostics {
    return { ...this.diagnostics, state: this.state }
  }

  private sendEvent(event: Record<string, unknown>): void {
    const socket = this.socket
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      throw new Error('Realtime WebSocket is not open')
    }
    socket.send(JSON.stringify(event))
  }

  private setState(state: RealtimeConnectionState, error?: string): void {
    this.state = state
    this.diagnostics.state = state
    for (const listener of this.stateListeners) listener(state, error)
  }
}
