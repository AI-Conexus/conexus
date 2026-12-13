// The one session `scripts/record-connector.ts` holds with Gmail (card #1670, unit #2223): the person
// signs in with the test account, the script keeps the cases the card lists and measures what it asks
// (testing T29). The terminal gets statuses and yes or no, never a mail (security S40). The login is
// `googleLogin` asking for `gmail.readonly` only, and the calls are built here on Google's origin.
import { codeRequest, refreshRequest } from '@conexus/connectors'
import { googleLogin } from '../packages/connectors/src/google.ts'
import { keepPageToken, quotaBurst } from './record-gmail-quota.ts'
import type { Findings } from './record-gmail-reads.ts'
import {
  call,
  emptyFindings,
  get,
  Listed,
  MESSAGES,
  otherReads,
  recordedCall,
  recordedMails,
} from './record-gmail-reads.ts'
import type { Granted, World } from './record-google-agenda-calls.ts'
import { granted, login } from './record-google-agenda-calls.ts'
import { localDoor } from './record-google-agenda-door.ts'
import type { Session } from './record-google-agenda-wire.ts'
import { Kept } from './record-google-agenda-wire.ts'

export type { Findings }

const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'
const WRONG = 'wrong-value-0000'

/** The Gmail login is Google's own (`googleLogin`) asking for reading only. */
function worldOf(s: Session, door: Awaited<ReturnType<typeof localDoor>>): World {
  const auth = googleLogin({ scopes: [GMAIL_SCOPE], credentialClass: 'EXCLUSIVE' })
  return { s, auth, door, kept: new Kept(s) }
}

/** Two renewals; whether the first access key still answers after each (any 401 on that key says it does not; a refused renewal is its own `recusa`, not the key ending). */
async function renewalsMeasured(w: World, first: Granted, findings: Findings): Promise<string> {
  let refresh = first.refresh
  if (refresh === null) throw new Error('Google sent no renewal key.')
  const statuses: number[] = []
  for (const name of ['renovacao', 'renovacao-2']) {
    const done = await granted(w, name, refreshRequest(w.auth, w.s.app, refresh))
    if (done.tokens?.refresh != null && done.tokens.refresh !== refresh) {
      findings.newRefreshKeySent = true
      refresh = done.tokens.refresh
    }
    const answer = await call(w, get(MESSAGES, { maxResults: '1' }), first.access)
    statuses.push(answer.status)
    w.s.say(`  K1 after ${name}: status ${answer.status}`)
  }
  findings.renewalEndsPreviousKey = statuses.includes(401)
  return refresh
}

async function refusals(w: World, access: string): Promise<void> {
  await recordedCall(w, 'recusa-chave-errada', get(MESSAGES, { maxResults: '1' }), WRONG)
  const missing = get(`${MESSAGES}/${WRONG}`, { format: 'full' })
  await recordedCall(w, 'recusa-id-inexistente', missing, access)
  const exchange = { code: WRONG, redirectUri: w.door.redirectUri, verifier: WRONG.repeat(3) }
  await granted(w, 'recusa-codigo', codeRequest(w.auth, w.s.app, exchange))
  const stranger = { clientId: w.s.app.clientId, clientSecret: WRONG }
  await granted(w, 'recusa-segredo', codeRequest(w.auth, stranger, exchange))
  await granted(w, 'recusa-renovacao', refreshRequest(w.auth, w.s.app, WRONG))
}

/** The pages: two of two rows and the empty one; the second page's token is for the follow-up. */
async function pages(w: World, access: string): Promise<string> {
  const first = await recordedCall(w, 'mensagens-1', get(MESSAGES, { maxResults: '2' }), access)
  if (first.status !== 200) throw new Error(`mensagens-1 answered ${first.status}.`)
  const next = Listed.parse(first.body).nextPageToken
  if (next === undefined) throw new Error('The account has fewer than 3 mails. Send some.')
  const second = get(MESSAGES, { maxResults: '2', pageToken: next })
  await recordedCall(w, 'mensagens-2', second, access)
  const nobody = { q: 'from:nobody-conexus@example.invalid', maxResults: '2' }
  await recordedCall(w, 'mensagens-vazia', get(MESSAGES, nobody), access)
  return next
}

/**
 * The whole session: a login without the mail box (for `recusa-sem-ler`), the one with it, the pages
 * and the mails, two renewals, the refusals and, last, the burst that gets the quota refusal.
 * The page token and the renewal key stay in the raw folder for `--case pagetoken-2h` and `-24h`.
 */
export async function gmailSession(s: Session): Promise<Findings> {
  const door = await localDoor(s.port)
  s.say(`Open ${door.origin} in the browser signed in to the test account.`)
  const w = worldOf(s, door)
  const findings = emptyFindings()
  try {
    const ask = 'Login 1 of 2: sign in with the test account and Continue. It asks no mail access.'
    const bare = await login(w, 'medida-troca-sem-ler', 'openid email', ask)
    await recordedCall(w, 'recusa-sem-ler', get(MESSAGES, { maxResults: '1' }), bare.access)
    const again = 'Login 2 of 2: sign in again, TICK the mail box, and Continue.'
    const full = await login(w, 'troca', null, again)
    if (!full.scope.split(' ').includes(GMAIL_SCOPE))
      throw new Error('The mail box was not ticked. Run it again and tick it.')
    const account = await recordedCall(w, 'conta', get('/oauth2/v3/userinfo', {}), full.access)
    if (account.status !== 200) throw new Error(`STOP: userinfo answered ${account.status}.`)
    const next = await pages(w, full.access)
    const first = await recordedMails(w, full.access, findings)
    await otherReads(w, full.access, findings)
    const refresh = await renewalsMeasured(w, full, findings)
    keepPageToken(s, refresh, next)
    await refusals(w, full.access)
    if (first !== null) await quotaBurst(w, full.access, first, findings)
    w.kept.write('findings.json', findings)
    return findings
  } finally {
    door.close()
  }
}
