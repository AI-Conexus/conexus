import type {
  FailureCode,
  ProblemAgents,
  ProblemField,
  ProblemPosition,
  ProblemReason,
} from '@conexus/contracts'
import { FAILURES, Problem } from '@conexus/contracts'

export class HubFailure extends Error {
  readonly code: FailureCode
  /**
   * True unless the browser read a whole answer from the Hub that settles the outcome. The Hub may
   * have acted, so a retry of a write must carry the same attempt key (code C37, web W24).
   */
  readonly outcomeUnknown: boolean
  /** The person the Hub's phrase names, for the rows that do. */
  readonly person: string | undefined
  /** The label of the operation a refusal names, for the rows that do (`NOT_IN_ROLE`); never the operation's id. */
  readonly operation: string | undefined
  /** The field and the reason a refusal of a form names (step 24.3), for the screen to show beside it. */
  readonly field: ProblemField | undefined
  readonly reason: ProblemReason | undefined
  /** The agents a refusal names, such as those that still use a tool (`TOOL_IN_USE`). */
  readonly agents: ProblemAgents | undefined
  /** The table a treatment refusal names, and where the SQL stops parsing, for the screen to show. */
  readonly table: string | undefined
  readonly position: ProblemPosition | undefined
  /** The place, from 0, of the test of the request that a treatment refusal names. */
  readonly test: number | undefined
  /** The part of the body the refusal is for, as a JSON Pointer (`/tests/0/column`). */
  readonly path: string | undefined
  /** The library's own `error.code` and the sentence of its row, for the failures the library's endpoints answer. */
  readonly authCode: string | undefined
  readonly text: string | undefined
  /**
   * The request's trace id, on a failure that is ours (status 500 and above): what a person passes
   * to support. A refusal of theirs carries none.
   */
  readonly supportCode: string | undefined

  constructor(
    code: FailureCode,
    options: {
      cause?: unknown
      outcomeUnknown?: boolean
      person?: string
      operation?: string
      field?: ProblemField
      reason?: ProblemReason
      agents?: ProblemAgents
      table?: string
      position?: ProblemPosition
      test?: number
      path?: string
      authCode?: string
      text?: string
      supportCode?: string
    } = {},
  ) {
    super(code, options)
    this.name = 'HubFailure'
    this.code = code
    this.outcomeUnknown = options.outcomeUnknown ?? true
    this.person = options.person
    this.operation = options.operation
    this.field = options.field
    this.reason = options.reason
    this.agents = options.agents
    this.table = options.table
    this.position = options.position
    this.test = options.test
    this.path = options.path
    this.authCode = options.authCode
    this.text = options.text
    this.supportCode = options.supportCode
  }
}

/** The body of a reply, or the failure that says it could not be read whole. */
export async function bodyOf(response: Response): Promise<unknown> {
  // biome-ignore lint/plugin: failureOf parses this unknown body with Problem next (C27)
  return response.json().catch((cause: unknown) => {
    throw new HubFailure('INTERNAL_UNEXPECTED', { cause })
  })
}

/**
 * A Hub Problem whose failure row `settles` says what the Hub did, which can be a change that
 * stands, such as an invitation whose e-mail failed; any other leaves the outcome unknown.
 */
export async function failureOf(response: Response): Promise<HubFailure> {
  return failureOfProblem(await bodyOf(response))
}

/** The failure a Problem body says, for a library client that read the Hub's answer itself. */
export function failureOfProblem(body: unknown): HubFailure {
  const problem = Problem.safeParse(body)
  if (!problem.success) return new HubFailure('INTERNAL_UNEXPECTED', { cause: problem.error })
  const { code } = problem.data
  const settled = FAILURES[code].settles
  return new HubFailure(code, {
    outcomeUnknown: !settled,
    person: problem.data.person,
    operation: problem.data.operation,
    field: problem.data.field,
    reason: problem.data.reason,
    agents: problem.data.agents,
    table: problem.data.table,
    position: problem.data.position,
    test: problem.data.test,
    path: problem.data.path,
    supportCode: problem.data.status >= 500 ? problem.data.traceId : undefined,
  })
}
