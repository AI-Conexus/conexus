import { extractToolResults, getAssistantMessageFromRunOutput } from '@mastra/evals/scorers/utils'

/**
 * What the agent said, read from its output: the text the app shows, which is the last assistant message with text.
 * `none` is a target that produced no output at all; an agent that ended its turn with nothing to say is `text`
 * with an empty string. The régua grades this text and nothing else (founder, 2026-12-12).
 */
export type Reading = { via: 'text'; text: string } | { via: 'none' }

export function readAnswer(output: unknown): Reading {
  if (!Array.isArray(output) || output.length === 0) return { via: 'none' }
  return { via: 'text', text: (getAssistantMessageFromRunOutput(output) ?? '').trim() }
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
