// The one session `scripts/record-connector.ts` holds with Gmail (card #1670, unit #2202): the person
// signs in with the test account, the script measures what the card asks and keeps every body the
// double needs (testing T29). The terminal gets statuses and yes or no, never a mail (security S40).
// Gmail has no definition yet, so the calls are built here against the Agenda's login and origin
// (`https://www.googleapis.com`), which are Google's own; the login asks for the Gmail box instead.
import { codeRequest, refreshRequest, toRequest } from '@conexus/connectors'
import { googleLogin } from '../packages/connectors/src/google.ts'
import type { Findings } from './record-gmail-reads.ts'
import {
  call,
  emptyFindings,
  get,
  Listed,
  lakeReads,
  MESSAGES,
  recordedCall,
  recordedMails,
} from './record-gmail-reads.ts'
import type { Granted, World } from './record-google-agenda-calls.ts'
import { granted, login } from './record-google-agenda-calls.ts'
import { localDoor } from './record-google-agenda-door.ts'
import type { Session } from './record-google-agenda-wire.ts'
import { Kept, MINUTE_MS, sent } from './record-google-agenda-wire.ts'

export type { Findings }

const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'
const WRONG = 'wrong-value-0000'
const SETTLE_MS = 10 * MINUTE_MS

/** The Gmail login is Google's own (`googleLogin`) asking for reading only; the Agenda's is the connector's. */
function worldOf(s: Session, door: Awaited<ReturnType<typeof localDoor>>): World {
  const auth = googleLogin({ scopes: [GMAIL_SCOPE], credentialClass: 'EXCLUSIVE' })
  return { s, auth, door, kept: new Kept(s) }
}

function agendaWorld(w: World): World {
  const { auth } = w.s.connector
  if (auth.kind !== 'oauth2_code') throw new Error('The connector has no OAuth login.')
  return { ...w, auth }
}

/** A renewal key's answer, asked without keeping the body: only whether Google still honours it. */
async function renewalStatus(w: World, refresh: string): Promise<number> {
  const answer = await sent(
    w.s,
    toRequest(w.s.connector, refreshRequest(w.auth, w.s.app, refresh), null),
  )
  return answer.status
}

/** Whether a renewal ends an earlier access key: any 401 on one says it does. */
async function renewalMeasured(w: World, first: Granted, findings: Findings): Promise<void> {
  const renewal = first.refresh
  if (renewal === null) throw new Error('Google sent no renewal key.')
  const statuses: number[] = []
  async function probe() {
    const answer = await call(w, get(MESSAGES, { maxResults: '1' }), first.access)
    statuses.push(answer.status)
    w.s.say(`  K1: status ${answer.status}`)
  }
  const second = await granted(w, 'renovacao', refreshRequest(w.auth, w.s.app, renewal))
  if (second.tokens?.refresh != null && second.tokens.refresh !== renewal)
    findings.newRefreshKeySent = true
  await probe()
  w.door.tell('Done: nothing more to do here. You may close this tab.')
  w.s.say('\n  waiting 10 minutes...')
  await w.s.wait(SETTLE_MS)
  await probe()
  findings.renewalEndsPreviousKey = statuses.includes(401) || second.status !== 200
}

async function refusals(w: World, access: string): Promise<void> {
  await recordedCall(w, 'recusa-chave-errada', get(MESSAGES, { maxResults: '1' }), WRONG)
  await recordedCall(
    w,
    'recusa-id-inexistente',
    get(`${MESSAGES}/${WRONG}`, { format: 'full' }),
    access,
  )
  const exchange = { code: WRONG, redirectUri: w.door.redirectUri, verifier: WRONG.repeat(3) }
  await granted(w, 'recusa-codigo', codeRequest(w.auth, w.s.app, exchange))
  const stranger = { clientId: w.s.app.clientId, clientSecret: WRONG }
  await granted(w, 'recusa-segredo', codeRequest(w.auth, stranger, exchange))
  await granted(w, 'recusa-renovacao', refreshRequest(w.auth, w.s.app, WRONG))
}

/** What an earlier login's keys still do after a later one. */
async function measuredAcrossLogins(
  w: World,
  earlier: Readonly<{ agenda: Granted; bare: Granted }>,
  findings: Findings,
): Promise<void> {
  const events = get('/calendar/v3/calendars/primary/events', { maxResults: '1' })
  findings.gmailLoginEndsAgendaKey = (await call(w, events, earlier.agenda.access)).status === 401
  if (earlier.bare.refresh !== null)
    findings.secondLoginEndsFirstRenewal = (await renewalStatus(w, earlier.bare.refresh)) !== 200
}

/**
 * The whole session: a login with the Agenda, a login without the Gmail box, and the one with it,
 * so that each later measure has its earlier key. Then the reads, the renewal, the refusals.
 */
export async function gmailSession(s: Session): Promise<Findings> {
  const door = await localDoor(s.port)
  s.say(`Open ${door.origin} in the browser signed in to the test account.`)
  const w = worldOf(s, door)
  const findings = emptyFindings()
  try {
    const agenda = await login(
      agendaWorld(w),
      'medida-agenda',
      null,
      'Login 1 of 3: sign in with the test account, TICK the calendar box, and Continue.',
    )
    const bare = await login(
      w,
      'troca-sem-ler',
      'openid email',
      'Login 2 of 3: sign in again and Continue. It asks no mail access.',
    )
    await recordedCall(w, 'recusa-sem-ler', get(MESSAGES, { maxResults: '1' }), bare.access)
    const full = await login(
      w,
      'troca',
      null,
      'Login 3 of 3: sign in again, TICK the mail box, and Continue.',
    )
    if (!full.scope.split(' ').includes(GMAIL_SCOPE))
      throw new Error('The mail box was not ticked. Run it again and tick it.')
    const account = await recordedCall(w, 'conta', get('/oauth2/v3/userinfo', {}), full.access)
    if (account.status !== 200) throw new Error(`STOP: userinfo answered ${account.status}.`)
    const first = await recordedCall(w, 'emails-1', get(MESSAGES, { maxResults: '2' }), full.access)
    findings.answersAtWwwGoogleapis = first.status === 200
    const next = Listed.parse(first.body).nextPageToken
    if (next === undefined) throw new Error('The account has fewer than 3 mails. Send some.')
    await recordedCall(
      w,
      'emails-2',
      get(MESSAGES, { maxResults: '2', pageToken: next }),
      full.access,
    )
    await recordedCall(
      w,
      'emails-vazia',
      get(MESSAGES, { q: 'from:nobody-conexus@example.invalid', maxResults: '2' }),
      full.access,
    )
    const found = await recordedMails(w, full.access, findings)
    await lakeReads(w, full.access, found, findings)
    await measuredAcrossLogins(w, { agenda, bare }, findings)
    await renewalMeasured(w, full, findings)
    await refusals(w, full.access)
    w.kept.write('findings.json', findings)
    return findings
  } finally {
    door.close()
  }
}
