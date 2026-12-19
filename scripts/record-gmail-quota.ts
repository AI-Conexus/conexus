// The two measures of the Gmail session that take time or force (card #2223): a burst of reads above
// 6,000 units in a minute until Google refuses (`recusa-cota`), and a follow-up step that reads a
// kept `pageToken` again 2 and 24 hours later. The terminal gets yes or no (security S40).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { refreshRequest, toRequest } from '@conexus/connectors'
import { z } from 'zod'
import { googleLogin } from '../packages/connectors/src/google.ts'
import type { Findings } from './record-gmail-reads.ts'
import { call, get, MESSAGES } from './record-gmail-reads.ts'
import type { World } from './record-google-agenda-calls.ts'
import type { Session } from './record-google-agenda-wire.ts'
import { sent } from './record-google-agenda-wire.ts'

const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'
/** A read of a message with `format=full` is 60 units: 150 of them are 9,000, above the 6,000 of a minute. */
const BURST_CALLS = 150
/** Google refuses many parallel calls for one user with a 429 of its own, long before the quota. */
const BATCH = 10
const CONCURRENCY_WAIT_MS = 2000
const STATE_FILE = 'pagetoken.state.json'
const FOLLOW_UP_FILE = 'pagetoken.follow-up.json'

const State = z.object({ refresh: z.string().min(1), pageToken: z.string().min(1) })
const Token = z.looseObject({ access_token: z.string().min(1) })

type Refusal = 'quota' | 'concurrency' | null

/**
 * Which refusal this is: the quota's is a 403 (the quota page) or a 429 (handle-errors, "User-rate limit
 * exceeded") with `rateLimitExceeded` or `userRateLimitExceeded`; "Too many concurrent requests" is a 429
 * of its own and is no quota.
 */
function refusalOf(answer: { status: number; body: unknown }): Refusal {
  const text = JSON.stringify(answer.body)
  if (/concurrent/i.test(text)) return answer.status === 429 ? 'concurrency' : null
  const status = answer.status
  if (
    (status === 403 || status === 429) &&
    /"reason":"(userRateLimitExceeded|rateLimitExceeded)"/.test(text)
  )
    return 'quota'
  return null
}

/**
 * Reads one mail again and again, in small batches, until Google refuses for quota; that answer is
 * `recusa-cota`. A refusal for concurrent calls is kept apart as `medida-concorrencia`, and the burst
 * goes on after a pause. Any other answer that is not a 200 is kept as `medida-recusa-rajada` and the
 * burst stops: a shape the code does not know leaves its body behind instead of being lost.
 */
export async function quotaBurst(
  w: World,
  access: string,
  id: string,
  findings: Findings,
): Promise<void> {
  const request = get(`${MESSAGES}/${id}`, { format: 'full' })
  let reads = 0
  for (let tries = 0; reads < BURST_CALLS && tries < BURST_CALLS * 4; tries += BATCH) {
    const settled = await Promise.allSettled(
      Array.from({ length: BATCH }, () => call(w, request, access)),
    )
    const batch = settled.flatMap((one) => (one.status === 'fulfilled' ? [one.value] : []))
    reads += batch.filter((one) => one.status === 200).length
    const concurrent = batch.find((one) => refusalOf(one) === 'concurrency')
    if (concurrent !== undefined) {
      w.kept.save('medida-concorrencia', request, concurrent)
      findings.concurrencyRefusalSeen = true
      await w.s.wait(CONCURRENCY_WAIT_MS)
    }
    const hit = batch.find((one) => refusalOf(one) === 'quota')
    if (hit !== undefined) {
      w.kept.save('recusa-cota', request, hit)
      findings.quotaRefusalObtained = true
      findings.quotaBodyHasRetryAfter = /Retry after/i.test(JSON.stringify(hit.body))
      return
    }
    const strange = batch.find((one) => one.status !== 200 && refusalOf(one) === null)
    if (strange !== undefined) {
      w.kept.save('medida-recusa-rajada', request, strange)
      w.s.say(
        '  The burst stopped on an answer the script does not know: read medida-recusa-rajada.raw.json before --swap.',
      )
    }
    // A call that failed (a timeout) must not end the session, nor take the answers of its batch with it:
    // they were all read above, and only now the burst stops.
    if (strange !== undefined || batch.length < settled.length) {
      findings.burstStoppedByOtherAnswer = true
      return
    }
  }
}

/** The renewal key and the page token, kept in the raw folder (outside the repository) for the follow-up. */
export function keepPageToken(s: Session, refresh: string, pageToken: string): void {
  mkdirSync(s.out, { recursive: true })
  writeFileSync(join(s.out, STATE_FILE), JSON.stringify({ refresh, pageToken }), { mode: 0o600 })
}

/** What the follow-up found: the page token works, does not, or the renewal itself was refused. */
type FollowUp = 'yes' | 'no' | 'renewal-refused'

/**
 * Reads the kept page again with a fresh access key: whether the token still works after `label`. A
 * refused renewal is a result of its own. The state file, which holds the renewal key, goes after the
 * 24 hours step even when it fails.
 */
export async function pageTokenFollowUp(s: Session, label: '2h' | '24h'): Promise<FollowUp> {
  try {
    const state = State.parse(JSON.parse(readFileSync(join(s.out, STATE_FILE), 'utf8')))
    const auth = googleLogin({ scopes: [GMAIL_SCOPE], credentialClass: 'EXCLUSIVE' })
    const renewed = await sent(
      s,
      toRequest(s.connector, refreshRequest(auth, s.app, state.refresh), null),
    )
    const token = Token.safeParse(renewed.body)
    const found = await readAgain(s, state, token.success ? token.data.access_token : null)
    s.say(`  pageToken after ${label}: ${found}`)
    record(s, label, found)
    return found
  } finally {
    if (label === '24h') rmSync(join(s.out, STATE_FILE), { force: true })
  }
}

async function readAgain(
  s: Session,
  state: z.infer<typeof State>,
  access: string | null,
): Promise<FollowUp> {
  if (access === null) return 'renewal-refused'
  const request = get(MESSAGES, { maxResults: '2', pageToken: state.pageToken })
  const answer = await sent(s, toRequest(s.connector, request, access))
  return answer.status === 200 ? 'yes' : 'no'
}

function record(s: Session, label: string, found: FollowUp): void {
  const file = join(s.out, FOLLOW_UP_FILE)
  let before: Record<string, string> = {}
  try {
    before = z.record(z.string(), z.string()).parse(JSON.parse(readFileSync(file, 'utf8')))
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
  }
  writeFileSync(file, `${JSON.stringify({ ...before, [label]: found }, null, 2)}\n`, {
    mode: 0o600,
  })
}
