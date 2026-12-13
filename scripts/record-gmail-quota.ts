// The two measures of the Gmail session that take time or force (card #2223): a burst of reads above
// 6,000 units in a minute until Google refuses (`recusa-cota`), and a follow-up step that reads a
// kept `pageToken` again 2 and 24 hours later. The terminal gets yes or no (security S40).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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
/** A read of a message is 5 units: 1,300 of them are 6,500 units, above the 6,000 of a minute. */
const BURST_CALLS = 1300
const BATCH = 50
const STATE_FILE = 'pagetoken.state.json'
const FOLLOW_UP_FILE = 'pagetoken.follow-up.json'

const State = z.object({ refresh: z.string().min(1), pageToken: z.string().min(1) })
const Token = z.looseObject({ access_token: z.string().min(1) })

function refused(answer: { status: number; body: unknown }): boolean {
  if (answer.status === 429) return true
  return (
    answer.status === 403 &&
    /rateLimitExceeded|userRateLimitExceeded|quota/i.test(JSON.stringify(answer.body))
  )
}

/** Reads one mail again and again, in batches, until Google refuses for quota; that answer is `recusa-cota`. */
export async function quotaBurst(
  w: World,
  access: string,
  id: string,
  findings: Findings,
): Promise<void> {
  const request = get(`${MESSAGES}/${id}`, { format: 'full' })
  for (let sent = 0; sent < BURST_CALLS; sent += BATCH) {
    const batch = await Promise.all(Array.from({ length: BATCH }, () => call(w, request, access)))
    const hit = batch.find(refused)
    if (hit === undefined) continue
    w.kept.save('recusa-cota', request, hit)
    findings.quotaRefusalObtained = true
    findings.quotaBodyHasRetryAfter = /Retry after/i.test(JSON.stringify(hit.body))
    return
  }
}

/** The renewal key and the page token, kept in the raw folder (outside the repository) for the follow-up. */
export function keepPageToken(s: Session, refresh: string, pageToken: string): void {
  mkdirSync(s.out, { recursive: true })
  writeFileSync(join(s.out, STATE_FILE), JSON.stringify({ refresh, pageToken }), { mode: 0o600 })
}

/** Reads the kept page again with a fresh access key: whether the token still works after `label`. */
export async function pageTokenFollowUp(s: Session, label: '2h' | '24h'): Promise<boolean> {
  const state = State.parse(JSON.parse(readFileSync(join(s.out, STATE_FILE), 'utf8')))
  const auth = googleLogin({ scopes: [GMAIL_SCOPE], credentialClass: 'EXCLUSIVE' })
  const renewed = await sent(
    s,
    toRequest(s.connector, refreshRequest(auth, s.app, state.refresh), null),
  )
  const access = Token.parse(renewed.body).access_token
  const request = get(MESSAGES, { maxResults: '2', pageToken: state.pageToken })
  const answer = await sent(s, toRequest(s.connector, request, access))
  const ok = answer.status === 200
  s.say(`  pageToken after ${label}: ${ok ? 'yes' : 'no'} (status ${answer.status})`)
  const file = join(s.out, FOLLOW_UP_FILE)
  let before: Record<string, boolean> = {}
  try {
    before = z.record(z.string(), z.boolean()).parse(JSON.parse(readFileSync(file, 'utf8')))
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
  }
  writeFileSync(file, `${JSON.stringify({ ...before, [label]: ok }, null, 2)}\n`, { mode: 0o600 })
  return ok
}
