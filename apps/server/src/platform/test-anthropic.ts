import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Sent } from './test-anthropic-body.ts'
import { sentOf } from './test-anthropic-body.ts'
import type { Block } from './test-anthropic-stream.ts'
import { chatFetchFrames, events, widthOf } from './test-anthropic-stream.ts'
import { isModelList } from './test-model-lists.ts'
import { replayed } from './test-recordings.ts'

export type { Sent }

type Lifetime = { after(cleanup: () => Promise<void> | void): void }

const MESSAGES_URL = 'https://api.anthropic.com/v1/messages'
const CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions'
const TOKEN_URL = 'https://console.anthropic.com/v1/oauth/token'
const MODEL = 'claude-sonnet-4-6'
/** What a provider's cybersecurity safeguard answers with (Mastra's `CyberRefusalHandler` reads it). */
const CYBER_REFUSAL = 'This content was flagged for possible cybersecurity risk.'
const PLANTED_REFUSAL = 'planted refusal SECRET-PLANTED-TEXT'
/** The line the subscription's endpoint requires first in the system of a bearer call. */
const SUBSCRIPTION_LINE = "You are Claude Code, Anthropic's official CLI for Claude."

/**
 * How the double answers one call: text, a `web_fetch` call, the blocks given, a provider's
 * refusal (`cyber`: its cybersecurity safeguard's message), a hang, an answer that waits for the
 * test to act first (`after`), a connection the provider resets in the middle of its stream, a recording of the
 * provider's own stream (`recordings/<name>.sse`), or (Chat Completions only) a stream that ends with
 * no content on Gemini's `MALFORMED_FUNCTION_CALL`, as CLIProxy relays it.
 */
type Settled =
  | { kind: 'text'; text: string }
  | { kind: 'fetch'; url: string }
  | { kind: 'blocks'; blocks: Block[]; stop?: 'max_tokens' | 'refusal' }
  | {
      kind: 'refuse'
      status: Refusal
      headers?: Record<string, string>
      cyber?: true
      message?: string
      type?: string
    }
  | { kind: 'hold'; until: Promise<void>; text?: string; rest?: string; before?: Block[] }
  | { kind: 'reset' }
  | { kind: 'recorded'; name: string }
  | { kind: 'malformed' }

export type Reply = Settled | { kind: 'after'; until: () => Promise<void>; reply: Settled }

/** The Messages API's `error.type` for each status it answers (its documented errors). */
const ERROR_TYPES = {
  400: 'invalid_request_error',
  401: 'authentication_error',
  402: 'billing_error',
  403: 'permission_error',
  404: 'not_found_error',
  429: 'rate_limit_error',
  500: 'api_error',
  529: 'overloaded_error',
} as const
type Refusal = keyof typeof ERROR_TYPES

export type Anthropic = {
  sent: Sent[]
  /** The token refreshes asked, by refresh token. */
  refreshed: string[]
  /** Every other address the process fetched, passed on to the real `fetch`. */
  elsewhere: string[]
  answer: (sent: Sent) => Reply
  /** The calls made to a second provider, Groq's Chat Completions, and how the double answers them. */
  chats: Sent[]
  chat: (sent: Sent) => Reply
  refresh: (refreshToken: string) => Refreshed | Promise<Refreshed>
}

type Refreshed = { status: number; tokens?: Tokens }
type Tokens = { access: string; refresh: string; expiresIn?: number }

const ChatBody = z.object({
  model: z.string().optional(),
  stream: z.boolean().optional(),
  tools: z
    .array(
      z.object({ function: z.object({ name: z.string(), description: z.string().optional() }) }),
    )
    .optional(),
  messages: z.array(
    z.object({
      role: z.string(),
      content: z.union([z.string(), z.array(z.object({ text: z.string() }).loose()), z.null()]),
    }),
  ),
})

function chatSentOf(init: RequestInit | undefined): Sent {
  const body = ChatBody.parse(JSON.parse(String(init?.body)))
  const texts = body.messages.flatMap((message) => {
    const { content } = message
    if (content === null) return []
    return typeof content === 'string' ? [content] : content.map((part) => String(part.text))
  })
  return {
    key: null,
    model: body.model ?? null,
    bearer: new Headers(init?.headers).get('authorization')?.replace(/^Bearer /, '') ?? null,
    stream: body.stream === true,
    tools: (body.tools ?? []).map((tool) => tool.function.name),
    descriptions: Object.fromEntries(
      (body.tools ?? []).map((tool) => [tool.function.name, tool.function.description ?? '']),
    ),
    // Chat Completions' tool declarations are not read into `schemas`: no test of this path needs them.
    schemas: {},
    declared: {},
    system: body.messages.find((message) => message.role === 'system')?.content?.toString() ?? '',
    systems: [],
    texts,
    media: [],
    thinking: null,
    cached: [],
    toolUses: [],
    toolResults: [],
    unfilled: null,
    body: JSON.parse(String(init?.body)),
  }
}

/** A chat stream that sends its first chunks, then the rest only after `until`, to hold a turn open. */
function heldChat(until: Promise<void>, lines: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream({
    async start(controller) {
      controller.enqueue(encoder.encode(lines.slice(0, 2).join('')))
      await until
      controller.enqueue(encoder.encode(lines.slice(2).join('')))
      controller.close()
    },
  })
}

/** Chat Completions' documented stream: chunks of `choices[].delta`, then `[DONE]`. */
function chatReplied(sent: Sent, reply: Reply, signal: AbortSignal | null | undefined): Response {
  if (reply.kind === 'recorded') return replayed(reply.name, signal)
  if (reply.kind === 'refuse') {
    const error = { error: { message: 'planted refusal', type: 'invalid_request_error' } }
    return Response.json(error, { status: reply.status, headers: reply.headers })
  }
  const text = reply.kind === 'text' || reply.kind === 'hold' ? (reply.text ?? '') : ''
  const base = { id: 'chatcmpl-test', created: 1, model: 'llama-3.3-70b-versatile' }
  const usage = { prompt_tokens: 3, completion_tokens: 3, total_tokens: 6 }
  if (!sent.stream) {
    const message = { role: 'assistant', content: text }
    const choices = [{ index: 0, message, finish_reason: 'stop' }]
    return Response.json({ ...base, object: 'chat.completion', choices, usage })
  }
  function chunk(delta: object, finish: string | null) {
    const choices = [{ index: 0, delta, finish_reason: finish }]
    return { ...base, object: 'chat.completion.chunk', choices }
  }
  const frames =
    reply.kind === 'fetch'
      ? chatFetchFrames(reply.url, chunk, usage)
      : reply.kind === 'malformed'
        ? [chunk({ role: 'assistant', content: '' }, null), chunk({}, 'MALFORMED_FUNCTION_CALL')]
        : [
            chunk({ role: 'assistant', content: '' }, null),
            chunk({ content: text }, null),
            { ...chunk({}, 'stop'), usage },
          ]
  const lines = [...frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`), 'data: [DONE]\n\n']
  if (reply.kind === 'hold') {
    return new Response(heldChat(reply.until, lines), {
      headers: { 'content-type': 'text/event-stream' },
    })
  }
  if (reply.kind === 'reset') return resetStream(lines.slice(0, 1))
  return new Response(lines.join(''), { headers: { 'content-type': 'text/event-stream' } })
}

/**
 * A stream that sends its text, then ends only after `until`, so a test holds a turn open; with no
 * text it sends nothing until then, a model called and silent. With `rest`, that text arrives as a
 * second delta after `until`, so the hold falls between two deltas of one answer.
 */
function heldStream(
  until: Promise<void>,
  text?: string,
  rest?: string,
  before: Block[] = [],
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  const frames = events(MODEL, [...before, { type: 'text', text: text ?? '' }], 'end_turn').split(
    '\n\n',
  )
  // The message's start, the blocks before the text, its text block's start and its text; then its end.
  const ahead = events(MODEL, before, 'end_turn').split('\n\n').length - 4
  const cut = text === undefined ? 0 : 1 + ahead + 2
  const head = frames.slice(0, cut)
  const tail = frames.slice(cut)
  const index = before.reduce((sum, block) => sum + widthOf(block), 0)
  const more = { type: 'content_block_delta', index, delta: { type: 'text_delta', text: rest } }
  return new ReadableStream({
    async start(controller) {
      controller.enqueue(encoder.encode(`${head.join('\n\n')}\n\n`))
      await until
      if (rest !== undefined) {
        controller.enqueue(
          encoder.encode(`event: content_block_delta\ndata: ${JSON.stringify(more)}\n\n`),
        )
      }
      controller.enqueue(encoder.encode(tail.join('\n\n')))
      controller.close()
    },
  })
}

/**
 * A stream whose connection the provider resets after its first frames, as Node's `fetch` reports
 * it: `terminated`, caused by the socket's `ECONNRESET`.
 */
function resetStream(head: string[]): Response {
  const encoder = new TextEncoder()
  const socket = Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' })
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(head.join('')))
      controller.error(new TypeError('terminated', { cause: socket }))
    },
  })
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } })
}

function replied(sent: Sent, reply: Settled, signal: AbortSignal | null | undefined): Response {
  if (reply.kind === 'recorded') return replayed(reply.name, signal)
  if (reply.kind === 'refuse') {
    const error = {
      type: 'error',
      error: {
        type: reply.type ?? ERROR_TYPES[reply.status],
        message: reply.message ?? (reply.cyber === true ? CYBER_REFUSAL : PLANTED_REFUSAL),
      },
    }
    const headers = { 'content-type': 'application/json', ...reply.headers }
    return new Response(JSON.stringify(error), { status: reply.status, headers })
  }
  if (reply.kind === 'hold') {
    return new Response(heldStream(reply.until, reply.text, reply.rest, reply.before), {
      headers: { 'content-type': 'text/event-stream' },
    })
  }
  if (reply.kind === 'malformed') throw new Error('The Messages API has no MALFORMED_FUNCTION_CALL')
  if (reply.kind === 'reset') {
    const [start = ''] = events(MODEL, [], 'end_turn').split('\n\n')
    return resetStream([`${start}\n\n`])
  }
  const blocks: Block[] =
    reply.kind === 'blocks'
      ? reply.blocks
      : reply.kind === 'text'
        ? [{ type: 'text', text: reply.text }]
        : [{ type: 'tool_use', name: 'web_fetch', input: { url: reply.url } }]
  const used = blocks.some((block) => block.type === 'tool_use') ? 'tool_use' : 'end_turn'
  const stop = reply.kind === 'blocks' ? (reply.stop ?? used) : used
  if (!sent.stream) {
    const content = blocks.flatMap((block): object[] => {
      if (block.type === 'text') return [block]
      return block.type === 'tool_use' ? [{ ...block, id: `toolu_${randomUUID()}` }] : []
    })
    const body = { id: 'msg_test', type: 'message', role: 'assistant', model: MODEL, content }
    const usage = { input_tokens: 3, output_tokens: 3 }
    return Response.json({ ...body, stop_reason: stop, stop_sequence: null, usage })
  }
  return new Response(events(MODEL, blocks, stop), {
    headers: { 'content-type': 'text/event-stream' },
  })
}

/** The Messages API's 400 for a conversation that holds a `tool_use` with no object `input`, or a `tool_result` with no `tool_use`. */
function unfilledRefused(path: string): Response {
  const error = {
    type: 'invalid_request_error',
    message: `${path}: ${path.endsWith('tool_use_id') ? 'unexpected `tool_use_id` found in `tool_result` blocks' : 'Field required'}`,
  }
  return Response.json({ type: 'error', error }, { status: 400 })
}

/**
 * Stands in for Anthropic at `fetch` (testing T14): the Messages API in its documented stream and
 * JSON shapes, its error body, and the subscription's token endpoint. Every call is recorded.
 */
export function plantAnthropic(t: Lifetime, answer: Anthropic['answer']): Anthropic {
  const real = globalThis.fetch
  const anthropic: Anthropic = {
    sent: [],
    refreshed: [],
    elsewhere: [],
    answer,
    chats: [],
    chat: () => ({ kind: 'text', text: 'ok' }),
    refresh: () => ({ status: 400 }),
  }
  const held: unknown[] = []
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url.startsWith(TOKEN_URL)) {
      const refreshToken = String(Object(JSON.parse(String(init?.body))).refresh_token)
      anthropic.refreshed.push(refreshToken)
      const { status, tokens } = await anthropic.refresh(refreshToken)
      if (tokens === undefined) return Response.json({ error: 'invalid_grant' }, { status })
      const body = {
        access_token: tokens.access,
        refresh_token: tokens.refresh,
        expires_in: tokens.expiresIn ?? 3600,
      }
      return Response.json(body, { status })
    }
    if (url.startsWith(CHAT_URL)) {
      const chat = chatSentOf(init)
      anthropic.chats.push(chat)
      return chatReplied(chat, anthropic.chat(chat), init?.signal)
    }
    if (!url.startsWith(MESSAGES_URL)) {
      if (!isModelList(url)) anthropic.elsewhere.push(url)
      return await real(input, init)
    }
    const sent = sentOf(init)
    anthropic.sent.push(sent)
    if (sent.unfilled !== null) return unfilledRefused(sent.unfilled)
    const unidentified = sent.bearer !== null && !sent.system.startsWith(SUBSCRIPTION_LINE)
    const reply = unidentified
      ? { kind: 'refuse' as const, status: 429 as const }
      : anthropic.answer(sent)
    if (reply.kind === 'after') {
      // A test's own failure inside `until` must fail the test, not look like the provider's.
      try {
        await reply.until()
      } catch (error) {
        held.push(error)
      }
      return replied(sent, reply.reply, init?.signal)
    }
    return replied(sent, reply, init?.signal)
  }
  t.after(() => {
    globalThis.fetch = real
    if (held.length > 0) throw new AggregateError(held, 'An `after` reply failed in its `until`')
  })
  return anthropic
}
