// The one session `scripts/record-connector.ts` holds with Google (card #1844): the person signs in,
// the script measures whether a renewal ends an earlier access key (decision 0077) and keeps every
// body the double needs (testing T29). The terminal gets statuses and yes or no (security S40).
import { refreshRequest } from '@conexus/connectors'
import type { Granted, World } from './record-google-agenda-calls.ts'
import {
  deletedEvent,
  granted,
  inclusive,
  login,
  markedThenNothing,
  read,
  recordedRead,
  refusals,
  who,
  wholeList,
} from './record-google-agenda-calls.ts'
import { localDoor } from './record-google-agenda-door.ts'
import type { Session } from './record-google-agenda-wire.ts'
import { Kept, MINUTE_MS } from './record-google-agenda-wire.ts'

const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events.readonly'

type Verdict = 'SHAREABLE' | 'EXCLUSIVE' | 'INCONCLUSIVE'

export type Findings = {
  verdict: Verdict
  newRefreshKeySent: boolean
  reads: Record<string, number>
  maxResultsMayChangeBetweenPages: boolean | null
  updatedMinIsInclusive: boolean | null
  cancelledRowsCarryUpdated: boolean | null
  deletedEventFields: string[]
}

const SETTLE_MS = 10 * MINUTE_MS

/**
 * Whether a renewal ends an earlier access key: any 401 on one, or a refused renewal key, says it
 * does; every read answered 200 inside the first key's hour says it does not.
 */
async function measured(w: World, first: Granted, findings: Findings): Promise<Verdict> {
  const renewal = first.refresh
  if (renewal === null) throw new Error('Google sent no renewal key.')
  const began = w.s.now().getTime()
  async function readWith(name: string, access: string) {
    const got = await read(w, { maxResults: 1 }, access)
    findings.reads[name] = got.answer.status
    w.s.say(`  ${name}: status ${got.answer.status}`)
  }
  async function renewed(name: string) {
    const got = await granted(w, name, refreshRequest(w.auth, w.s.app, renewal ?? ''))
    findings.reads[name] = got.status
    if (got.tokens?.refresh != null && got.tokens.refresh !== renewal)
      findings.newRefreshKeySent = true
    return got
  }
  await readWith('K1', first.access)
  const second = await renewed('renovacao')
  await readWith('K1 right after K2', first.access)
  w.door.tell('Done: nothing more to do here. You may close this tab.')
  w.s.say('\n  waiting 10 minutes...')
  await w.s.wait(SETTLE_MS)
  await readWith('K1 after 10 minutes', first.access)
  const third = await renewed('renovacao-2')
  await readWith('K1 after K3', first.access)
  if (second.tokens !== null) await readWith('K2 after K3', second.tokens.access)
  if (third.tokens !== null) await readWith('K3', third.tokens.access)
  const statuses = Object.values(findings.reads)
  const refused = [second, third].some((one) => one.status === 400 || one.status === 401)
  if (refused || statuses.includes(401)) return 'EXCLUSIVE'
  const inTime = w.s.now().getTime() - began < first.expiresInSeconds * 1000
  return inTime && statuses.every((status) => status === 200) ? 'SHAREABLE' : 'INCONCLUSIVE'
}

function worldOf(s: Session, door: Awaited<ReturnType<typeof localDoor>>): World {
  const { auth } = s.connector
  if (auth.kind !== 'oauth2_code') throw new Error('The connector has no OAuth login.')
  return { s, auth, door, kept: new Kept(s) }
}

/** The short session for what the copy still lacks: one login, one event, two bodies. */
export async function agendaCopySession(s: Session): Promise<void> {
  const door = await localDoor(s.port)
  s.say(`Open ${door.origin} in the browser signed in to the test account.`)
  try {
    const w = worldOf(s, door)
    const full = await login(w, 'troca', null, 'Sign in, TICK the calendar box, and Continue.')
    if (!full.scope.split(' ').includes(CALENDAR_SCOPE))
      throw new Error('The calendar box was not ticked. Run it again and tick it.')
    await markedThenNothing(w, full.access)
    door.tell('Done: nothing more to do here. You may close this tab.')
  } finally {
    door.close()
  }
}

/**
 * The whole session. The login without the calendar comes first, so that no later login disturbs
 * the measured one, and the person has nothing to do during the wait.
 */
export async function agendaSession(s: Session): Promise<Findings> {
  const door = await localDoor(s.port)
  s.say(`Open ${door.origin} in the browser signed in to the test account.`)
  const w = worldOf(s, door)
  const findings: Findings = {
    verdict: 'INCONCLUSIVE',
    newRefreshKeySent: false,
    reads: {},
    maxResultsMayChangeBetweenPages: null,
    updatedMinIsInclusive: null,
    cancelledRowsCarryUpdated: null,
    deletedEventFields: [],
  }
  try {
    const bare = await login(
      w,
      'troca-sem-agenda',
      'openid email',
      'Login 1 of 2: sign in with the test account and Continue. It asks no calendar access.',
    )
    await recordedRead(w, 'recusa-sem-escopo', { maxResults: 1 }, bare.access)
    const full = await login(
      w,
      'troca',
      null,
      'Login 2 of 2: sign in again, TICK the calendar box, and Continue.',
    )
    if (!full.scope.split(' ').includes(CALENDAR_SCOPE))
      throw new Error('The calendar box was not ticked. Run it again and tick it.')
    await who(w, full.access)
    const rows = await wholeList(w, full.access, findings)
    const cancelled = rows.filter((row) => row.status === 'cancelled')
    findings.cancelledRowsCarryUpdated =
      cancelled.length === 0 ? null : cancelled.every((row) => row.updated !== undefined)
    findings.updatedMinIsInclusive = await inclusive(w, full.access, rows)
    findings.deletedEventFields = await deletedEvent(w, full.access)
    findings.verdict = await measured(w, full, findings)
    await refusals(w, full.access)
    w.kept.write('findings.json', findings)
    return findings
  } finally {
    door.close()
  }
}
