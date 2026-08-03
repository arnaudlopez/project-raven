import { EventEmitter } from 'events'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import WebSocket from 'ws'
import {
  OPENAI_REALTIME_MODEL,
  OPENAI_REALTIME_URL,
  OpenAIRealtimeClient,
} from '../realtime/openAIRealtimeClient'

class FakeSocket extends EventEmitter {
  readyState = WebSocket.CONNECTING
  bufferedAmount = 0
  sent: string[] = []
  close = vi.fn((code?: number, reason?: string) => {
    this.readyState = WebSocket.CLOSED
    this.emit('close', code ?? 1000, Buffer.from(reason ?? ''))
  })

  send(data: string): void {
    this.sent.push(data)
  }

  open(): void {
    this.readyState = WebSocket.OPEN
    this.emit('open')
  }

  message(event: Record<string, unknown>): void {
    this.emit('message', Buffer.from(JSON.stringify(event)))
  }
}

describe('OpenAIRealtimeClient', () => {
  let socket: FakeSocket
  let socketFactory: ReturnType<typeof vi.fn>
  let client: OpenAIRealtimeClient

  beforeEach(() => {
    socket = new FakeSocket()
    socketFactory = vi.fn(() => socket)
    client = new OpenAIRealtimeClient({
      socketFactory,
      connectTimeoutMs: 1000,
      now: () => 1234,
    })
  })

  async function connect(): Promise<void> {
    const connected = client.connect({ apiKey: 'test-only-key', instructions: 'Stable prompt' })
    socket.open()
    socket.message({ type: 'session.updated', session: { id: 'sess-1' } })
    await connected
  }

  it('opens the documented gpt-realtime-2.1 WebSocket with auth confined to socket options', async () => {
    await connect()
    expect(socketFactory).toHaveBeenCalledWith(
      OPENAI_REALTIME_URL,
      expect.objectContaining({ headers: { Authorization: 'Bearer test-only-key' } }),
    )
    expect(OPENAI_REALTIME_URL).toContain(`model=${OPENAI_REALTIME_MODEL}`)
    expect(client.getDiagnostics()).not.toHaveProperty('apiKey')
  })

  it('configures a conversation session for 24 kHz input and text-only manual responses', async () => {
    await connect()
    const update = JSON.parse(socket.sent[0])
    expect(update).toMatchObject({
      type: 'session.update',
      session: {
        type: 'realtime',
        model: 'gpt-realtime-2.1',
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
      },
    })
  })

  it('sends Base64 PCM and drops rather than queues audio under backpressure', async () => {
    client = new OpenAIRealtimeClient({ socketFactory, maxBufferedBytes: 10 })
    const connected = client.connect({ apiKey: 'test-only-key', instructions: 'Prompt' })
    socket.open()
    socket.message({ type: 'session.updated' })
    await connected

    expect(client.appendAudio(Buffer.from([1, 2, 3, 4]))).toBe(true)
    expect(JSON.parse(socket.sent.at(-1)!)).toEqual({
      type: 'input_audio_buffer.append',
      audio: Buffer.from([1, 2, 3, 4]).toString('base64'),
    })

    socket.bufferedAmount = 11
    expect(client.appendAudio(Buffer.alloc(8))).toBe(false)
    expect(client.getDiagnostics()).toMatchObject({
      state: 'suspended',
      audioChunksSent: 1,
      audioChunksDropped: 1,
    })
  })

  it('creates only text OOB coach responses with turn and generation metadata', async () => {
    await connect()
    client.createOobResponse({
      lane: 'ghost_reply',
      turnId: 'item-1',
      generation: 7,
      instructions: 'Say it now',
    })
    expect(JSON.parse(socket.sent.at(-1)!)).toMatchObject({
      type: 'response.create',
      response: {
        conversation: 'none',
        metadata: { lane: 'ghost_reply', turn_id: 'item-1', generation: '7' },
        output_modalities: ['text'],
        reasoning: { effort: 'low' },
        max_output_tokens: 160,
      },
    })
  })

  it('keeps structured coaching out of the conversation and requires its function tool', async () => {
    await connect()
    client.createOobResponse({
      lane: 'coach_frame',
      turnId: 'item-2',
      generation: 8,
      instructions: 'Publish the board',
      toolChoice: 'required',
      tool: {
        type: 'function',
        name: 'publish_coach_frame',
        description: 'Publish',
        parameters: { type: 'object' },
      },
    })
    expect(JSON.parse(socket.sent.at(-1)!)).toMatchObject({
      type: 'response.create',
      response: {
        conversation: 'none',
        metadata: { lane: 'coach_frame', turn_id: 'item-2', generation: '8' },
        tools: [{ type: 'function', name: 'publish_coach_frame' }],
        tool_choice: 'required',
      },
    })
  })

  it('cancels a specific response by response_id', async () => {
    await connect()
    client.cancelResponse('resp-1')
    expect(JSON.parse(socket.sent.at(-1)!)).toEqual({
      type: 'response.cancel',
      response_id: 'resp-1',
    })
  })

  it('activates live instruction updates only after session.updated', async () => {
    await connect()
    let settled = false
    const updated = client.updateInstructions('Updated brief').then(() => { settled = true })
    const event = JSON.parse(socket.sent.at(-1)!)
    expect(event).toMatchObject({ type: 'session.update', session: { instructions: 'Updated brief' } })
    await Promise.resolve()
    expect(settled).toBe(false)
    socket.message({ type: 'session.updated' })
    await updated
    expect(settled).toBe(true)
  })

  it('rejects the candidate instruction revision on a matching nested protocol error', async () => {
    await connect()
    const updated = client.updateInstructions('Rejected brief')
    const event = JSON.parse(socket.sent.at(-1)!)
    socket.message({ type: 'error', error: { event_id: event.event_id, message: 'Invalid instructions' } })
    await expect(updated).rejects.toThrow('Invalid instructions')
  })

  it('can explicitly commit a bounded audio fixture', async () => {
    await connect()
    client.commitAudio()
    expect(JSON.parse(socket.sent.at(-1)!)).toEqual({ type: 'input_audio_buffer.commit' })
  })

  it('fails closed if the server emits forbidden model audio', async () => {
    await connect()
    socket.message({ type: 'response.output_audio.delta', delta: 'forbidden' })
    expect(socket.close).toHaveBeenCalledWith(1008, 'audio output forbidden')
    expect(client.getDiagnostics()).toMatchObject({ state: 'error', protocolErrors: 1 })
  })

  it('never sends without an open configured socket', () => {
    expect(client.appendAudio(Buffer.alloc(640))).toBe(false)
    expect(client.getDiagnostics().audioChunksDropped).toBe(1)
  })
})
