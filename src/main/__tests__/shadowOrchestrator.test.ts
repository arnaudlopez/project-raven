import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OobResponseRequest, RealtimeServerEvent } from '../realtime/openAIRealtimeClient'
import { ShadowOrchestrator } from '../realtime/shadowOrchestrator'

class FakeClient {
  listener: ((event: RealtimeServerEvent) => void) | null = null
  createOobResponse = vi.fn((_request: OobResponseRequest) => 'event-1')
  cancelResponse = vi.fn()

  onEvent(listener: (event: RealtimeServerEvent) => void): () => void {
    this.listener = listener
    return () => { this.listener = null }
  }

  emit(event: RealtimeServerEvent): void {
    this.listener?.(event)
  }
}

describe('ShadowOrchestrator', () => {
  let client: FakeClient
  let onDelta: ReturnType<typeof vi.fn>
  let onMetric: ReturnType<typeof vi.fn>
  let orchestrator: ShadowOrchestrator
  let now: number

  beforeEach(() => {
    client = new FakeClient()
    onDelta = vi.fn()
    onMetric = vi.fn()
    now = 1000
    orchestrator = new ShadowOrchestrator(client, {
      now: () => now,
      onGhostReplyDelta: onDelta,
      onMetric,
    })
    orchestrator.start()
  })

  it('waits for conversation.item.done before creating the ghost reply', () => {
    client.emit({ type: 'input_audio_buffer.committed', item_id: 'item-1' })
    expect(client.createOobResponse).not.toHaveBeenCalled()
    client.emit({ type: 'conversation.item.done', item: { id: 'item-1' } })

    expect(client.createOobResponse).toHaveBeenCalledWith(expect.objectContaining({
      lane: 'ghost_reply',
      turnId: 'item-1',
      generation: 1,
      reasoningEffort: 'low',
    }))
  })

  it('streams only deltas correlated to the current response generation', () => {
    client.emit({ type: 'input_audio_buffer.committed', item_id: 'item-1' })
    client.emit({ type: 'conversation.item.done', item: { id: 'item-1' } })
    client.emit({
      type: 'response.created',
      response: {
        id: 'resp-1',
        metadata: { lane: 'ghost_reply', turn_id: 'item-1', generation: '1' },
      },
    })
    client.emit({ type: 'response.output_text.delta', response_id: 'resp-1', delta: 'Bonjour' })

    expect(onDelta).toHaveBeenCalledWith({
      responseId: 'resp-1',
      turnId: 'item-1',
      generation: 1,
      delta: 'Bonjour',
      text: 'Bonjour',
      firstDelta: true,
    })

    now = 1100
    client.emit({ type: 'response.output_text.delta', response_id: 'resp-1', delta: ' !' })
    expect(onDelta).toHaveBeenLastCalledWith(expect.objectContaining({
      delta: ' !',
      text: 'Bonjour !',
      firstDelta: false,
    }))
  })

  it('targets cancellation and ignores late deltas after new speech', () => {
    client.emit({ type: 'input_audio_buffer.committed', item_id: 'item-1' })
    client.emit({ type: 'conversation.item.done', item: { id: 'item-1' } })
    client.emit({
      type: 'response.created',
      response: {
        id: 'resp-old',
        metadata: { lane: 'ghost_reply', turn_id: 'item-1', generation: '1' },
      },
    })
    client.emit({ type: 'input_audio_buffer.speech_started' })
    client.emit({ type: 'response.output_text.delta', response_id: 'resp-old', delta: 'stale' })

    expect(client.cancelResponse).toHaveBeenCalledWith('resp-old')
    expect(onDelta).not.toHaveBeenCalled()
  })

  it('keeps an in-flight coach update alive when speech resumes', async () => {
    const onCoachFrame = vi.fn()
    orchestrator.stop()
    orchestrator = new ShadowOrchestrator(client, { onCoachFrame })
    orchestrator.start()

    client.emit({ type: 'input_audio_buffer.committed', item_id: 'item-keep' })
    client.emit({ type: 'conversation.item.done', item: { id: 'item-keep' } })
    await Promise.resolve()
    client.emit({
      type: 'response.created',
      response: { id: 'ghost-keep', metadata: { lane: 'ghost_reply', turn_id: 'item-keep', generation: '1' } },
    })
    client.emit({
      type: 'response.created',
      response: { id: 'coach-keep', metadata: { lane: 'coach_frame', turn_id: 'item-keep', generation: '1' } },
    })

    client.emit({ type: 'input_audio_buffer.speech_started' })

    expect(client.cancelResponse).toHaveBeenCalledWith('ghost-keep')
    expect(client.cancelResponse).not.toHaveBeenCalledWith('coach-keep')

    const update = {
      version: 1,
      turnId: 'item-keep',
      generation: 1,
      topic: 'Mission produit',
      sourceHint: 'system',
      createdAt: '2026-08-03T14:00:00.000Z',
      cards: [{
        id: 'ask-success', type: 'ASK', title: 'Succès', body: 'Quel résultat validera la mission ?',
        rationale: 'Le critère manque.', priority: 90, confidence: 0.9, status: 'active',
        expiresAt: '2026-08-03T14:02:00.000Z',
      }],
    }
    client.emit({
      type: 'response.function_call_arguments.done',
      response_id: 'coach-keep',
      arguments: JSON.stringify(update),
    })

    expect(onCoachFrame).toHaveBeenCalledWith(update)
  })

  it('rejects response.created events from an obsolete generation', () => {
    client.emit({ type: 'input_audio_buffer.speech_started' })
    client.emit({
      type: 'response.created',
      response: {
        id: 'resp-old',
        metadata: { lane: 'ghost_reply', turn_id: 'item-0', generation: '0' },
      },
    })
    expect(client.cancelResponse).toHaveBeenCalledWith('resp-old')
  })

  it('records response completion timing and usage without retaining raw output', () => {
    client.emit({ type: 'input_audio_buffer.committed', item_id: 'item-1' })
    client.emit({ type: 'conversation.item.done', item: { id: 'item-1' } })
    client.emit({
      type: 'response.created',
      response: {
        id: 'resp-1',
        metadata: { lane: 'ghost_reply', turn_id: 'item-1', generation: '1' },
      },
    })
    client.emit({ type: 'response.output_text.delta', response_id: 'resp-1', delta: 'Go' })
    now = 1300
    client.emit({
      type: 'response.done',
      response: { id: 'resp-1', status: 'completed', usage: { total_tokens: 12 } },
    })

    expect(onMetric).toHaveBeenCalledWith({
      lane: 'ghost_reply',
      responseId: 'resp-1',
      turnId: 'item-1',
      generation: 1,
      firstDeltaAt: 1000,
      doneAt: 1300,
      status: 'completed',
      usage: { total_tokens: 12 },
    })
  })

  it('starts ghost before the asynchronous coach lane and publishes a correlated function frame', async () => {
    const onCoachFrame = vi.fn()
    let releaseKnowledge!: (value: string) => void
    const knowledge = new Promise<string>((resolve) => { releaseKnowledge = resolve })
    orchestrator.stop()
    orchestrator = new ShadowOrchestrator(client, {
      buildCoachInstructions: () => knowledge,
      onCoachFrame,
    })
    orchestrator.start()

    client.emit({ type: 'input_audio_buffer.committed', item_id: 'item-2' })
    client.emit({ type: 'conversation.item.done', item: { id: 'item-2' } })
    expect(client.createOobResponse).toHaveBeenCalledTimes(1)
    expect(client.createOobResponse).toHaveBeenNthCalledWith(1, expect.objectContaining({ lane: 'ghost_reply' }))

    releaseKnowledge('Coach with local context')
    await Promise.resolve()
    expect(client.createOobResponse).toHaveBeenNthCalledWith(2, expect.objectContaining({
      lane: 'coach_frame',
      tool: expect.objectContaining({ name: 'publish_coach_frame' }),
      toolChoice: 'required',
    }))

    client.emit({
      type: 'response.created',
      response: { id: 'coach-1', metadata: { lane: 'coach_frame', turn_id: 'item-2', generation: '1' } },
    })
    client.emit({
      type: 'response.created',
      response: { id: 'ghost-2', metadata: { lane: 'ghost_reply', turn_id: 'item-2', generation: '1' } },
    })
    client.emit({ type: 'response.output_text.delta', response_id: 'ghost-2', delta: 'Je propose' })
    const frame = {
      version: 1,
      turnId: 'item-2',
      generation: 1,
      topic: 'Décision',
      sourceHint: 'system',
      createdAt: '2026-08-02T20:00:00.000Z',
      cards: [{
        id: 'ask-deadline', type: 'ASK', title: 'Échéance', body: 'Quelle est la date cible ?',
        rationale: 'La date manque.', priority: 80, confidence: 0.9, status: 'active',
        expiresAt: '2026-08-02T20:02:00.000Z',
      }],
    }
    client.emit({ type: 'response.function_call_arguments.done', response_id: 'coach-1', arguments: JSON.stringify(frame) })
    expect(onCoachFrame).toHaveBeenCalledWith(frame)
  })

  it('publishes complete function arguments from the documented response.done output', async () => {
    const onCoachFrame = vi.fn()
    orchestrator.stop()
    orchestrator = new ShadowOrchestrator(client, { onCoachFrame })
    orchestrator.start()
    client.emit({ type: 'input_audio_buffer.committed', item_id: 'item-3' })
    client.emit({ type: 'conversation.item.done', item: { id: 'item-3' } })
    await Promise.resolve()
    client.emit({
      type: 'response.created',
      response: { id: 'coach-3', metadata: { lane: 'coach_frame', turn_id: 'item-3', generation: '1' } },
    })
    const frame = {
      version: 1, turnId: 'item-3', generation: 1, topic: 'Risque', sourceHint: 'overlap',
      createdAt: '2026-08-02T20:00:00.000Z',
      cards: [{ id: 'watch-risk', type: 'WATCH', title: 'Risque', body: 'Budget incertain', rationale: '', priority: 90, confidence: 0.8, status: 'active', expiresAt: '2026-08-02T20:02:00.000Z' }],
    }
    client.emit({
      type: 'response.done',
      response: { id: 'coach-3', status: 'completed', output: [{ type: 'function_call', name: 'publish_coach_frame', arguments: JSON.stringify(frame) }] },
    })
    expect(onCoachFrame).not.toHaveBeenCalled()
    client.emit({
      type: 'response.created',
      response: { id: 'ghost-3', metadata: { lane: 'ghost_reply', turn_id: 'item-3', generation: '1' } },
    })
    client.emit({ type: 'response.output_text.delta', response_id: 'ghost-3', delta: 'Je propose' })
    expect(onCoachFrame).toHaveBeenCalledWith(frame)
  })
})
