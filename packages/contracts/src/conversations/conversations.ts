import { z } from 'zod'
import type { FailureCode } from '../core/failures.ts'

/**
 * Where the Hub serves Mastra's own session routes of the Builder, behind its guard (decision
 * 0050), as the screen's `MastraClient` asks them, and the controller they name.
 */
export const CONVERSATION_ROUTES = '/api/builder'
export const BUILDER_CONTROLLER = 'builder'

export const ConversationId = z.uuid().brand('ConversationId')
export type ConversationId = z.infer<typeof ConversationId>

/** A model of the router's registry, such as `anthropic/claude-sonnet-5-5` (decision 0049). */
export const ModelId = z.string().min(1).max(200).brand('ModelId')
export type ModelId = z.infer<typeof ModelId>

/** A model's provider, its name before the first slash as the router splits it, or null. */
export function providerOfModel(model: string): string | null {
  const slash = model.indexOf('/')
  return slash > 0 && slash < model.length - 1 ? model.slice(0, slash) : null
}

/** How hard the model reasons before it answers, the controller's `AgentControllerThinkingLevel`. */
export const EFFORTS = ['off', 'low', 'medium', 'high', 'xhigh', 'max'] as const
export const Effort = z.enum(EFFORTS)
export type Effort = z.infer<typeof Effort>

/**
 * The effort a model runs at for `effort`, given the efforts it accepts, lowest first: the same; or
 * for a level it lacks the nearest level below it, else its lowest level; `off` only where listed.
 * The Hub asks the provider by it and the screen names it, so the two never differ.
 */
export function runningEffort(efforts: readonly [Effort, ...Effort[]], effort: Effort): Effort {
  if (efforts.includes(effort)) return effort
  const levels = efforts.filter((each) => each !== 'off')
  const rank = Effort.options.indexOf(effort)
  return (
    levels.findLast((level) => Effort.options.indexOf(level) <= rank) ?? levels[0] ?? efforts[0]
  )
}

/** The failures a turn ends with, rows of the failure table that the screen reads by code. */
export const TurnFailureCode = z.enum([
  'RUN_BUSY',
  'MODEL_NO_ACCOUNT',
  'MODEL_ACCOUNTS_LIMITED',
  'MODEL_ACCOUNTS_NO_CREDIT',
  'MODEL_ACCOUNTS_REFUSED',
  'MODEL_CALL_FAILED',
  'MODEL_REFUSED',
  'MODEL_ANSWER_CUT',
  'SAVE_REFUSED',
  'GIT_RESTORE_NEEDED',
  'MACHINE_LOST',
  'MACHINE_UNAVAILABLE',
  'HUB_UPDATED',
  'INTERNAL_UNEXPECTED',
] as const satisfies readonly FailureCode[])
export type TurnFailureCode = z.infer<typeof TurnFailureCode>
