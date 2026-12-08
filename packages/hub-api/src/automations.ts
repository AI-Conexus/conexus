import { z } from 'zod'
import { AutomationId } from './assistant.ts'
import { CONNECTIONS_MAX, ConnectionId } from './connectors.ts'
import { ConversationId } from './conversations.ts'
import type { FailureCode } from './failures.ts'

/** The id the Assistant's conversations carry for the automation that opened them, re-exported with the automation's own shapes. */
export { AutomationId }

export const AUTOMATION_NAME_MAX = 80
export const AUTOMATION_PROMPT_MAX = 4000

export const HourMinute = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
export const Weekday = z.enum(['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'])
export type Weekday = z.infer<typeof Weekday>

/** When an automation runs, always at a time of day in São Paulo (founder F1): every day, weekdays, chosen days of the week, or a day of the month up to 28. */
export const Cadence = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('DAILY'), time: HourMinute }),
  z.object({ kind: z.literal('WEEKDAYS'), time: HourMinute }),
  z.object({ kind: z.literal('WEEKLY'), days: z.array(Weekday).min(1).max(7), time: HourMinute }),
  z.object({ kind: z.literal('MONTHLY'), day: z.int().min(1).max(28), time: HourMinute }),
])
export type Cadence = z.infer<typeof Cadence>

export const AutomationName = z.string().trim().min(1).max(AUTOMATION_NAME_MAX)
export const AutomationPrompt = z.string().trim().min(1).max(AUTOMATION_PROMPT_MAX)

/**
 * How a run failed (code C21: a closed set): a turn's codes without the Builder's own (`RUN_BUSY`,
 * `SAVE_REFUSED`, `GIT_RESTORE_NEEDED`), with the run's.
 */
export const AutomationFailureCode = z.enum([
  'MODEL_NO_ACCOUNT',
  'MODEL_ACCOUNTS_LIMITED',
  'MODEL_ACCOUNTS_NO_CREDIT',
  'MODEL_ACCOUNTS_REFUSED',
  'MODEL_CALL_FAILED',
  'MODEL_REFUSED',
  'MODEL_ANSWER_CUT',
  'MACHINE_UNAVAILABLE',
  'MACHINE_LOST',
  'HUB_UPDATED',
  'INTERNAL_UNEXPECTED',
  'DATABASE_UNAVAILABLE',
  'INTERRUPTED',
  'SCHEDULE_PUBLISH_FAILED',
] as const satisfies readonly FailureCode[])
export type AutomationFailureCode = z.infer<typeof AutomationFailureCode>

/** How a run ended, the workflow's output, one per run. */
export const RunOutcome = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('DONE'), conversationId: ConversationId }),
  z.object({
    kind: z.literal('FAILED'),
    code: AutomationFailureCode,
    conversationId: ConversationId.nullable(),
  }),
  z.object({ kind: z.literal('SKIPPED'), reason: z.literal('OWNER_CANNOT_ASK') }),
])
export type RunOutcome = z.infer<typeof RunOutcome>

/** Mastra's id of a run of the automation's schedule: `sched_<automationId>_<ms>`. */
export const AutomationRunId = z
  .string()
  .regex(/^sched_schedule_conexus-automation-[0-9a-f-]{36}_\d{1,15}$/)
  .brand('AutomationRunId')
export type AutomationRunId = z.infer<typeof AutomationRunId>

export const RunTrigger = z.enum(['SCHEDULED', 'MANUAL'])
export type RunTrigger = z.infer<typeof RunTrigger>

/**
 * What `propose_automation` answers (step 24.2, U3): an automation as the Assistant wrote it, for the
 * person to create with one touch; the place is the conversation's. It lives here and not in
 * `assistant.ts`, which this file already imports.
 */
export const ProposedAutomation = z.object({
  name: AutomationName,
  prompt: AutomationPrompt,
  cadence: Cadence,
  connections: z.array(ConnectionId).max(CONNECTIONS_MAX),
})
export type ProposedAutomation = z.infer<typeof ProposedAutomation>
