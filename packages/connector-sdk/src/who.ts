import type { z } from 'zod'
import type { AccountOf } from './operation.ts'
import type { LocalizedText } from './text.ts'

/**
 * The route that says whose a grant is, and how its answer is read. `refusal` is what the person
 * reads when `answer` refuses the account with `ACCOUNT_REFUSED`: a grant the connector will not
 * link, such as one that opens several sites when it serves one.
 */
export type ReportedWho = Readonly<{
  path: `/${string}`
  answer: z.ZodType<AccountOf>
  refusal?: LocalizedText
}>

/** The `params` of the one issue a `who.answer` raises for an account it refuses (a zod `refine`). */
export const ACCOUNT_REFUSED = Object.freeze({ refused: 'ACCOUNT' })

export type WhoRead =
  | Readonly<{ kind: 'OK'; account: AccountOf }>
  | Readonly<{ kind: 'REFUSED'; text: LocalizedText }>
  | Readonly<{ kind: 'UNREADABLE' }>

function isRefusal(issue: z.core.$ZodIssue): boolean {
  return issue.code === 'custom' && issue.params?.refused === ACCOUNT_REFUSED.refused
}

/** A 2xx answer of `who.path`: the account, the connector's refusal when every issue is its mark, or unreadable. */
export function whoRead(who: ReportedWho, body: unknown): WhoRead {
  const read = who.answer.safeParse(body)
  if (read.success) return { kind: 'OK', account: read.data }
  const { refusal } = who
  if (refusal !== undefined && read.error.issues.every(isRefusal))
    return { kind: 'REFUSED', text: refusal }
  return { kind: 'UNREADABLE' }
}
