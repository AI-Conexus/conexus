import type { Agent } from '@mastra/core/agent'
import { z } from 'zod'
import type { EvalItem } from './dataset.ts'
import type { GuardedLake } from './lake-tools.ts'

export const VariantId = z.string().min(1).brand<'VariantId'>()
export type VariantId = z.infer<typeof VariantId>

/** The most steps one question may take, and the most tool calls before it is scored as too many. */
export const MAX_STEPS = 40

/** A question asked again after a provider error, at most this many times; the judge's call follows the same rule. */
export const REPEATS_AFTER_PROVIDER_ERROR = 2

export type ProviderErrorCode = 'PROVIDER_529' | 'PROVIDER_429' | 'PROVIDER_5XX' | 'TIMEOUT'

/** What one question became. Only `answered` is scored; the other two are counted apart and never a wrong answer. */
export type TurnResult =
  | { kind: 'answered'; output: unknown; traceId: string | null; threadId: string }
  | { kind: 'provider_error'; code: ProviderErrorCode; traceId: string | null }
  | { kind: 'harness_error'; code: string; traceId: string | null }

export type AskContext = { attempt: number; resourceId: string; threadId: string }

/** The agent under test, behind the one call the driver needs. A new conversation and a new person per call. */
export type Target = {
  id: VariantId
  /** What one question to this variant is expected to cost; `ComparisonArgs.perQuestionUsd` without it. */
  perQuestionUsd?: number
  ask(item: EvalItem, context: AskContext): Promise<TurnResult>
  /** Whether the lake the variant reads is ready; the comparison does not start when it is not. */
  ready?(): Promise<{ ready: true } | { ready: false; code: 'LAKE_NOT_READY' }>
}

type WithStatus = {
  statusCode?: unknown
  status?: unknown
  cause?: unknown
  lastError?: unknown
  name?: unknown
  message?: unknown
}

/** The provider's failure in an error as Mastra throws it, however deep the AI SDK wrapped it. */
export function providerErrorCode(error: unknown, depth = 0): ProviderErrorCode | null {
  if (typeof error !== 'object' || error === null || depth > 3) return null
  const held: WithStatus = error
  const status = Number(held.statusCode ?? held.status)
  if (status === 529) return 'PROVIDER_529'
  if (status === 429) return 'PROVIDER_429'
  if (status >= 500 && status < 600) return 'PROVIDER_5XX'
  const label = `${String(held.name ?? '')} ${String(held.message ?? '')}`
  if (/timeout|timed out|aborterror/i.test(label)) return 'TIMEOUT'
  return providerErrorCode(held.cause, depth + 1) ?? providerErrorCode(held.lastError, depth + 1)
}

/**
 * An agent of the laboratory with the lake's two tools: a bare `Agent`, not the Hub's AgentController, so a comparison
 * through it measures the idea and not the product's agent (skill `conexus-eval`, step 3).
 *
 * Mastra retries a failing model call by itself (twice, unless the agent says otherwise); the error that reaches
 * here has already been retried, and the driver repeats the question on top of that.
 */
export function labAgentTarget(id: VariantId, agent: Agent, lake: GuardedLake): Target {
  return {
    id,
    async ask(item, context) {
      lake.take()
      let traceId: string | null = null
      try {
        const result = await agent.generate(item.input, {
          memory: { thread: context.threadId, resource: context.resourceId },
          returnScorerData: true,
          maxSteps: MAX_STEPS,
        })
        traceId = result.traceId ?? null
        const events = lake.take()
        if (events.includes('DEADLINE')) return { kind: 'harness_error', code: 'DEADLINE', traceId }
        if (events.includes('LAKE_NOT_READY'))
          return { kind: 'harness_error', code: 'LAKE_NOT_READY', traceId }
        if (events.includes('BUSY_GAVE_UP'))
          return { kind: 'harness_error', code: 'BUSY_GAVE_UP', traceId }
        if (result.scoringData === undefined)
          return { kind: 'harness_error', code: 'NO_SCORING_DATA', traceId }
        return {
          kind: 'answered',
          output: result.scoringData.output,
          traceId,
          threadId: context.threadId,
        }
      } catch (error) {
        lake.take()
        const code = providerErrorCode(error)
        if (code) return { kind: 'provider_error', code, traceId }
        return { kind: 'harness_error', code: 'AGENT_THREW', traceId }
      }
    },
    async ready() {
      const answer = await lake.read({ kind: 'QUERY', sql: 'SELECT 1' })
      lake.take()
      return answer.kind === 'LAKE_NOT_READY'
        ? { ready: false, code: 'LAKE_NOT_READY' }
        : { ready: true }
    },
  }
}
