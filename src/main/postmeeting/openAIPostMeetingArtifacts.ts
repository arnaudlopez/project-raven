import type { FinalTranscript, PostMeetingArtifacts } from './types'

interface OpenAIResponsePayload {
  status?: unknown
  output_text?: unknown
  output?: unknown
  error?: { message?: unknown } | null
}

interface ArtifactPayload {
  title: string
  summary: string
  key_points: string[]
  decisions: Array<{ text: string; source_segment_indexes: number[] }>
  actions: Array<{
    text: string
    owner: string | null
    due_date: string | null
    source_segment_indexes: number[]
  }>
}

export interface OpenAIPostMeetingArtifactsOptions {
  fetchImpl?: typeof fetch
  endpoint?: string
  model?: string
  timeoutMs?: number
  now?: () => number
}

export class OpenAIPostMeetingArtifacts {
  readonly model: string
  private readonly fetchImpl: typeof fetch
  private readonly endpoint: string
  private readonly timeoutMs: number
  private readonly now: () => number

  constructor(options: OpenAIPostMeetingArtifactsOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch
    this.endpoint = options.endpoint ?? 'https://api.openai.com/v1/responses'
    this.model = options.model ?? 'gpt-5.6-terra'
    this.timeoutMs = options.timeoutMs ?? 5 * 60 * 1000
    this.now = options.now ?? Date.now
  }

  async generate(args: { apiKey: string; transcript: FinalTranscript }): Promise<PostMeetingArtifacts> {
    if (!args.apiKey.trim()) throw new Error('OpenAI API key is required for post-meeting artifacts')
    if (!args.transcript.text.trim()) throw new Error('A non-empty transcript is required for post-meeting artifacts')

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      const response = await this.fetchImpl(this.endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${args.apiKey}`,
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.model,
          store: false,
          reasoning: { effort: 'low' },
          max_output_tokens: 4096,
          instructions: ARTIFACT_INSTRUCTIONS,
          input: JSON.stringify({
            meeting_id: args.transcript.meetingId,
            segments: args.transcript.segments.map((segment, index) => ({
              index,
              source: segment.source,
              start_ms: segment.startMs,
              end_ms: segment.endMs,
              text: segment.text,
            })),
          }),
          text: {
            format: {
              type: 'json_schema',
              name: 'raven_postmeeting_artifacts',
              strict: true,
              schema: ARTIFACT_SCHEMA,
            },
          },
        }),
      })
      if (!response.ok) {
        throw new Error(`OpenAI artifact request failed with HTTP ${response.status}`)
      }
      const responsePayload = await response.json() as OpenAIResponsePayload
      if (responsePayload.status !== 'completed') {
        const detail = typeof responsePayload.error?.message === 'string'
          ? `: ${responsePayload.error.message}`
          : ''
        throw new Error(`OpenAI artifact response was not completed${detail}`)
      }
      const outputText = extractOutputText(responsePayload)
      const payload = validateArtifactPayload(JSON.parse(outputText) as unknown, args.transcript.segments.length)
      return {
        version: 1,
        model: this.model,
        createdAt: this.now(),
        title: payload.title,
        summary: payload.summary,
        keyPoints: payload.key_points,
        decisions: payload.decisions.map((decision, index) => ({
          id: `decision-${index + 1}`,
          text: decision.text,
          sourceSegmentIndexes: decision.source_segment_indexes,
        })),
        actions: payload.actions.map((action, index) => ({
          id: `action-${index + 1}`,
          text: action.text,
          owner: action.owner,
          dueDate: action.due_date,
          status: 'open',
          sourceSegmentIndexes: action.source_segment_indexes,
        })),
      }
    } finally {
      clearTimeout(timer)
    }
  }
}

const ARTIFACT_INSTRUCTIONS = `You produce faithful post-meeting artifacts from a transcript.
Use the transcript's language. Never invent decisions, owners, deadlines, or facts.
Every decision and action must cite zero or more valid segment indexes; use an empty array when provenance is unavailable.
Use null for an unknown owner or deadline. Keep the summary concise and useful.`

const ARTIFACT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'summary', 'key_points', 'decisions', 'actions'],
  properties: {
    title: { type: 'string' },
    summary: { type: 'string' },
    key_points: { type: 'array', items: { type: 'string' } },
    decisions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['text', 'source_segment_indexes'],
        properties: {
          text: { type: 'string' },
          source_segment_indexes: { type: 'array', items: { type: 'integer' } },
        },
      },
    },
    actions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['text', 'owner', 'due_date', 'source_segment_indexes'],
        properties: {
          text: { type: 'string' },
          owner: { type: ['string', 'null'] },
          due_date: { type: ['string', 'null'] },
          source_segment_indexes: { type: 'array', items: { type: 'integer' } },
        },
      },
    },
  },
} as const

function extractOutputText(payload: OpenAIResponsePayload): string {
  if (typeof payload.output_text === 'string' && payload.output_text.trim()) return payload.output_text
  if (!Array.isArray(payload.output)) throw new Error('OpenAI artifact response did not contain output text')
  for (const item of payload.output) {
    if (!item || typeof item !== 'object' || !('content' in item) || !Array.isArray(item.content)) continue
    for (const content of item.content) {
      if (content && typeof content === 'object' && 'type' in content && content.type === 'output_text'
        && 'text' in content && typeof content.text === 'string') return content.text
    }
  }
  throw new Error('OpenAI artifact response did not contain output text')
}

function validateArtifactPayload(value: unknown, segmentCount: number): ArtifactPayload {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid post-meeting artifact object')
  const candidate = value as Record<string, unknown>
  if (typeof candidate.title !== 'string' || typeof candidate.summary !== 'string') {
    throw new Error('Invalid post-meeting title or summary')
  }
  const keyPoints = stringArray(candidate.key_points, 'key_points')
  const decisions = objectArray(candidate.decisions, 'decisions').map((item) => ({
    text: requiredString(item.text, 'decision.text'),
    source_segment_indexes: segmentIndexes(item.source_segment_indexes, segmentCount),
  }))
  const actions = objectArray(candidate.actions, 'actions').map((item) => ({
    text: requiredString(item.text, 'action.text'),
    owner: nullableString(item.owner, 'action.owner'),
    due_date: nullableString(item.due_date, 'action.due_date'),
    source_segment_indexes: segmentIndexes(item.source_segment_indexes, segmentCount),
  }))
  return {
    title: candidate.title.trim(),
    summary: candidate.summary.trim(),
    key_points: keyPoints,
    decisions,
    actions,
  }
}

function objectArray(value: unknown, label: string): Array<Record<string, unknown>> {
  if (!Array.isArray(value) || value.some((item) => !item || typeof item !== 'object' || Array.isArray(item))) {
    throw new Error(`Invalid ${label}`)
  }
  return value as Array<Record<string, unknown>>
}

function stringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) throw new Error(`Invalid ${label}`)
  return value.map((item) => item.trim()).filter(Boolean)
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Invalid ${label}`)
  return value.trim()
}

function nullableString(value: unknown, label: string): string | null {
  if (value === null) return null
  if (typeof value !== 'string') throw new Error(`Invalid ${label}`)
  return value.trim() || null
}

function segmentIndexes(value: unknown, segmentCount: number): number[] {
  if (!Array.isArray(value) || value.some((index) => !Number.isInteger(index))) {
    throw new Error('Invalid source_segment_indexes')
  }
  return [...new Set(value as number[])].filter((index) => index >= 0 && index < segmentCount)
}
