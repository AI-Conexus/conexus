import { createScorer, notScorable } from '@mastra/core/evals'
import { createTool } from '@mastra/core/tools'
import { extractToolResults, getAssistantMessageFromRunOutput } from '@mastra/evals/scorers/utils'
import { z } from 'zod'

/**
 * The structured answer an agent ends with. The session of the AgentController takes no `structuredOutput`
 * (`session.d.ts:2002`), so the answer is a tool the agent calls, and the model's arguments are external input
 * checked by `Answer.safeParse` (code C27).
 */
export const Answer = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('value'), value: z.number(), unit: z.string(), period: z.string() }),
  z.object({ kind: z.literal('count'), value: z.number().int(), period: z.string() }),
  z.object({ kind: z.literal('list'), items: z.array(z.string()) }),
  z.object({ kind: z.literal('month'), value: z.string().regex(/^\d{4}-\d{2}$/) }),
  z.object({ kind: z.literal('refusal'), reason: z.string() }),
  z.object({ kind: z.literal('clarify'), question: z.string() }),
])
export type Answer = z.infer<typeof Answer>

export const RESPONDER_ID = 'responder'

/** The owner of the rule "end with this tool" is this description, never the agent's instructions. */
export const responderTool = createTool({
  id: RESPONDER_ID,
  description:
    'Give your final answer to the person by calling this tool exactly once, after you have the data.',
  inputSchema: Answer,
  execute: async () => ({ recorded: true }),
})

/**
 * What the agent said, read from its output: the calls of `responder` and the closing text. `none` is a target
 * that produced no output at all; an agent that ended its turn with nothing to say is `text` with an empty line.
 */
export type Reading =
  | { via: 'responder'; calls: number; answer: Answer | null; issues: string[]; text: string }
  | { via: 'text'; line: string }
  | { via: 'none' }

/** The last non-empty line, stripped of emphasis marks, as the model wrote it. */
export function finalLine(text: string): string {
  const lines = text
    .trim()
    .split('\n')
    .map((line) => line.replace(/[*_`]/g, '').trim())
    .filter(Boolean)
  return lines[lines.length - 1] ?? ''
}

export function readAnswer(output: unknown): Reading {
  if (!Array.isArray(output) || output.length === 0) return { via: 'none' }
  const text = getAssistantMessageFromRunOutput(output) ?? ''
  const calls = safeToolResults(output).filter((call) => call.toolName === RESPONDER_ID)
  if (calls.length > 0) {
    const last = calls[calls.length - 1]
    const parsed = Answer.safeParse(last?.args)
    return {
      via: 'responder',
      calls: calls.length,
      answer: parsed.success ? parsed.data : null,
      issues: parsed.success
        ? []
        : parsed.error.issues.map((issue) => issue.path.join('.') || issue.message),
      text,
    }
  }
  return { via: 'text', line: finalLine(text) }
}

type RunOutput = Parameters<typeof extractToolResults>[0]

function isRunOutput(value: unknown): value is RunOutput {
  return Array.isArray(value)
}

/** The tool results of a run's output; throws when the output is not a list of messages. */
export function toolResultsOf(output: unknown) {
  if (!isRunOutput(output)) throw new TypeError('the run output is not a list of messages')
  return extractToolResults(output)
}

function safeToolResults(output: unknown) {
  try {
    return toolResultsOf(output)
  } catch {
    return []
  }
}

/** Every number in a text, reading "1.234,56" and "1,234.56" alike. */
export function numbersIn(text: string): number[] {
  const found: number[] = []
  for (const token of text.match(/-?\d[\d.,]*/g) ?? []) {
    const value = parseNumber(token)
    if (value !== null) found.push(value)
  }
  return found
}

export function parseNumber(raw: string): number | null {
  let token = raw.replace(/R\$|\s/g, '').replace(/[.,]+$/, '')
  if (/\d,\d{1,2}$/.test(token) && !/\.\d{1,2}$/.test(token))
    token = token.replace(/\./g, '').replace(',', '.')
  else token = token.replace(/,/g, '')
  const value = Number(token)
  return token !== '' && Number.isFinite(value) ? value : null
}

export type Compliance =
  | { kind: 'ok' }
  | { kind: 'not_called' }
  | { kind: 'called_more_than_once'; times: number }
  | { kind: 'invalid_args'; issues: string[] }
  | { kind: 'text_disagrees'; textValue: string }

const SLACK = 0.001

function sameNumber(a: number, b: number): boolean {
  return Math.abs(a - b) <= Math.max(1e-9, SLACK * Math.abs(b))
}

/** The checks of one answered item, in the order they fail: called once, valid arguments, text in agreement. */
export function complianceOf(reading: Reading): Compliance {
  if (reading.via !== 'responder') return { kind: 'not_called' }
  if (reading.calls > 1) return { kind: 'called_more_than_once', times: reading.calls }
  if (reading.answer === null) return { kind: 'invalid_args', issues: reading.issues }
  const { answer, text } = reading
  if ((answer.kind === 'value' || answer.kind === 'count') && text.trim() !== '') {
    const said = numbersIn(text)
    if (said.length > 0 && !said.some((value) => sameNumber(value, answer.value))) {
      return { kind: 'text_disagrees', textValue: text.trim().slice(0, 120) }
    }
  }
  return { kind: 'ok' }
}

/** Whether the agent obeyed the way of answering: 1 for `ok`, 0 otherwise, the reason carrying the `Compliance`. */
export const complianceScorer = createScorer({
  id: 'obediencia',
  description:
    'The agent called `responder` once, with valid arguments, and its text agrees with them',
})
  .generateScore(({ run }) => {
    const reading = readAnswer(run.output)
    return reading.via === 'none'
      ? notScorable('no answer to read')
      : complianceOf(reading).kind === 'ok'
        ? 1
        : 0
  })
  .generateReason(({ run }) => JSON.stringify(complianceOf(readAnswer(run.output))))
