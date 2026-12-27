// Copyright (c) 2025 Kepler Software, Inc. Licensed under the Apache License, Version 2.0; a copy is
// in claude/THIRD_PARTY_LICENSE.txt.
// The token budgets are from @mastra/code-sdk 1.14.0, src/providers/anthropic-thinking.ts
// (`ANTHROPIC_THINKING_BUDGET_TOKENS`) and google-thinking.ts (`GEMINI_25_BUDGETS`). Which levels a
// model takes, and how it is asked, comes from Mastra's reasoning data; whether a Claude model can
// stop reasoning comes from the Anthropic provider's own model capabilities.

import { getModelCapabilities } from '@ai-sdk/anthropic/internal'
import type { ModelId } from '@conexus/contracts'
import { Effort, runningEffort } from '@conexus/contracts'
import type { ModelReasoningOption } from '@mastra/core/llm'
import { getModelReasoningOptions, parseModelString } from '@mastra/core/llm'
import type { z } from 'zod'

const ActiveEffort = Effort.exclude(['off'])
type Active = z.infer<typeof ActiveEffort>

const ACTIVE = ActiveEffort.options
const BUDGET_TOKENS = {
  // Counts toward max_tokens: stays under the 32k output cap of Opus 4.0 and 4.1.
  anthropic: { low: 4096, medium: 8192, high: 16384, xhigh: 24576, max: 24576 },
  google: { low: 1024, medium: 8192, high: 24576, xhigh: 24576, max: 24576 },
} as const satisfies Record<string, Record<Active, number>>
const THINKING_PROVIDERS = ['anthropic', 'google', 'openai'] as const
type ThinkingProvider = (typeof THINKING_PROVIDERS)[number]

/** How a model reasons, as Mastra's data (`getModelReasoningOptions`) lists it. */
type Reasoning = {
  /** The levels the model takes, in order: the efforts it lists, or else one per budget. */
  levels: readonly [Active, ...Active[]]
  /** Whether the model can stop reasoning; one that always reasons cannot. */
  canStop: boolean
}

function isThinking(provider: string | null): provider is ThinkingProvider {
  return THINKING_PROVIDERS.some((each) => each === provider)
}

function reasoningOf(model: ModelId): Reasoning | undefined {
  const { provider } = parseModelString(model)
  if (!isThinking(provider)) return undefined
  const options = getModelReasoningOptions(model) ?? []
  const listed = options.flatMap((option) => (option.type === 'effort' ? option.values : []))
  const efforts = ACTIVE.filter((level) => listed.includes(level))
  const [budget] = options.flatMap((option) => (option.type === 'budget_tokens' ? [option] : []))
  const table = provider === 'openai' ? undefined : BUDGET_TOKENS[provider]
  const tokens =
    budget === undefined || table === undefined
      ? undefined
      : (level: Active) =>
          Math.min(Math.max(table[level], budget.min ?? 0), budget.max ?? Number.POSITIVE_INFINITY)
  const budgets =
    tokens === undefined
      ? []
      : ACTIVE.filter((level) => ACTIVE.find((each) => tokens(each) === tokens(level)) === level)
  const [first, ...rest] = efforts.length > 0 ? efforts : budgets
  if (first === undefined) return undefined
  return { levels: [first, ...rest], canStop: canStop(model, provider, options, listed) }
}

/**
 * Whether the model can stop reasoning. A Claude model the provider says rejects `disabled` always
 * reasons. OpenAI lists a `none` effort; Gemini takes a zero budget when Mastra's data gives it a
 * toggle or its budget starts at zero.
 */
function canStop(
  model: ModelId,
  provider: ThinkingProvider,
  options: readonly ModelReasoningOption[],
  listed: readonly string[],
): boolean {
  switch (provider) {
    case 'anthropic':
      return !getModelCapabilities(parseModelString(model).modelId).rejectsThinkingDisabled
    case 'openai':
      return listed.includes('none')
    case 'google': {
      return options.some(
        (option) =>
          option.type === 'toggle' || (option.type === 'budget_tokens' && option.min === 0),
      )
    }
    default:
      return provider satisfies never
  }
}

/**
 * The efforts a model accepts, from Mastra's reasoning data, lowest first: `off` only when the
 * model can stop reasoning; a model with no reasoning control takes `off` alone.
 */
export function effortsOf(model: ModelId): [Effort, ...Effort[]] {
  const reasoning = reasoningOf(model)
  return reasoning === undefined ? ['off'] : effortsIn(reasoning)
}

function effortsIn(reasoning: Reasoning): [Effort, ...Effort[]] {
  return reasoning.canStop ? ['off', ...reasoning.levels] : [...reasoning.levels]
}

/**
 * The level a conversation on `model` starts at when `wanted` is kept: the same if the model takes
 * it, else the nearest below it, else the model's lowest (`runningEffort`, one rule for the start
 * and for the step).
 */
export function effortFor(model: ModelId, wanted: Effort): Effort {
  return runningEffort(effortsOf(model), wanted)
}
