import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { z } from 'zod'
import { tokenRequest } from './auth.ts'
import { assertDeclaredByProvider, SENT_AT } from './conformance-declared.ts'
import type { Fake, OAuthFake, Recordings } from './conformance-session.ts'
import {
  answeredEach,
  consent,
  exchange,
  loginWith,
  signIn,
  verifierAndChallenge,
} from './conformance-session.ts'
import {
  assertDeletesColumns,
  assertListsWalk,
  assertTreatedColumns,
} from './conformance-tables.ts'
import type { Connector } from './definition.ts'
import { inProbeOrder } from './definition.ts'
import { nextLinkOf } from './link.ts'
import { logoProblems } from './logo.ts'
import type { OAuth2CodeAuth } from './oauth.ts'
import { authorizeUrl, basicOf, codeRequest } from './oauth.ts'
import type { Account, Operation, OperationId, ProviderAnswer } from './operation.ts'
import { OPERATION_CLASSES, requestOf } from './operation.ts'
import { toRequest } from './request.ts'
import { connectorSkill } from './skill.ts'
import { TEXT_LANGUAGES } from './text.ts'

/** Every request the probes build, as text: the URL, the headers and the body. */
async function textOf(request: Request): Promise<string> {
  const headers = [...request.headers].map(([name, value]) => `${name}:${value}`).join('\n')
  return `${request.url}\n${headers}\n${await request.clone().text()}`
}

/** The `earlier` a probe gets, noting each key it asks for. */
class Watched extends Map<OperationId, unknown> {
  readonly asked = new Set<OperationId>()
  override get(key: OperationId) {
    this.asked.add(key)
    return super.get(key)
  }
  override has(key: OperationId) {
    this.asked.add(key)
    return super.has(key)
  }
}

/** The probe reads only the sources it declares, and has nothing to read when any one is missing. */
function assertSources(
  operation: Operation<unknown, unknown>,
  earlier: ReadonlyMap<OperationId, unknown>,
): void {
  const watched = new Watched(earlier)
  operation.probe(watched)
  for (const key of watched.asked)
    assert.ok(operation.from.includes(key), `${operation.id} reads ${key} without declaring it`)
  for (const source of operation.from) {
    const missing = new Map(earlier)
    missing.delete(source)
    assert.equal(operation.probe(missing), null, `${operation.id} without ${source}`)
  }
}

/**
 * What a LINK read's output reads from the body, with the next page the answer's `Link` header names
 * added where the body names none: the value the operation's `answer` must come to. A header that
 * names no next page leaves the body's reading as it is.
 */
function withHeaderLink(read: unknown, raw: ProviderAnswer): unknown {
  const next = nextLinkOf(raw.headers?.link)
  if (typeof read !== 'object' || read === null || 'seguinte' in read || next === undefined)
    return read
  return { ...read, temMais: true, seguinte: next }
}

/** Each probe, in order, from the sources it declares, answered with the value its output schema reads from the body. */
export async function answerInOrder(connector: Connector, fake: Fake): Promise<void> {
  await answeredEach(connector, fake, async ({ operation, earlier, raw, value }) => {
    assertSources(operation, earlier)
    // A ready operation's `output` reads the body itself; a door entry's is the shape of the
    // value its answer takes out of an envelope, so the value is what it must accept.
    if (connector.operations.includes(operation)) {
      const read = operation.output.parse(raw.body)
      // A LINK read may take the next page's link from a header, which the body's schema cannot see.
      const expected = operation.list?.paging.kind === 'LINK' ? withHeaderLink(read, raw) : read
      assert.deepEqual(expected, value, operation.id)
    } else assert.ok(operation.output.safeParse(value).success, operation.id)
  })
}

function assertDeclared(connector: Connector): void {
  const all = inProbeOrder(connector)
  assert.equal(new Set(all.map((operation) => operation.id)).size, all.length)
  assert.match(connector.version, /^\d+\.\d+\.\d+$/)
  assert.ok(
    connectorSkill(connector, []).content.split('\n').length < 500,
    'SKILL.md stays under the 500 lines Mastra recommends',
  )
}

/** Each write is a `write` that never repeats, builds a POST from its probe's input, and is no read of the connector. */
function assertWrites(connector: Connector): void {
  for (const operation of connector.writes ?? []) {
    assert.equal(operation.class, 'write', operation.id)
    assert.equal(operation.idempotent, false, `${operation.id} never repeats`)
    assert.deepEqual(operation.from, [], `${operation.id} reads nothing earlier`)
    const input = operation.probe(new Map())
    assert.notEqual(input, null, `${operation.id} has a probe`)
    assert.equal(requestOf(operation, input, { ref: null }, SENT_AT).method, 'POST', operation.id)
  }
}

/** The account, the catalog's facts, the logo and, for pasted fields, where each key comes from. */
function assertShown(connector: Connector): void {
  assert.ok(connector.account.kind, 'the account')
  for (const language of TEXT_LANGUAGES)
    assert.ok(!connector.summary[language].includes('\n'), `a summary line in ${language}`)
  assert.deepEqual(logoProblems(connector.logo), [], 'the logo')
  if (connector.auth.kind !== 'client_credentials') return
  for (const [name, field] of Object.entries(connector.auth.fields)) {
    const { text, url } = field.help
    for (const language of TEXT_LANGUAGES)
      assert.ok(!text[language].includes('\n'), `${name} has a line of help in ${language}`)
    assert.ok(URL.canParse(url) && new URL(url).protocol === 'https:', `${name} help url`)
  }
}

/** Wrong fields are refused at the login; for OAuth a wrong verifier is, and the code is spent by the try. */
async function assertWrongKeyRefused(connector: Connector, fake: Fake): Promise<void> {
  const { auth } = connector
  if (auth.kind === 'client_credentials' && 'credential' in fake) {
    const wrong = Object.fromEntries(
      Object.keys(fake.credential).map((name) => [name, 'wrong-value']),
    )
    assert.equal((await loginWith(connector, auth, fake, wrong)).kind, 'AUTH_REFUSED')
    return
  }
  assert.ok(auth.kind === 'oauth2_code' && 'app' in fake)
  if (auth.kind !== 'oauth2_code' || !('app' in fake)) return
  const { verifier, challenge } = verifierAndChallenge()
  const code = await consent(auth, connector, fake, challenge)
  if (auth.authorize.pkce === 'NONE') {
    // With no PKCE nothing proves the code's owner but the app's own keys: another secret is refused,
    // and a code is good once.
    const wrong = await exchange(auth, connector, wrongApp(fake), { code, verifier })
    assert.notEqual(wrong.kind, 'OK', 'a wrong secret is refused')
    assert.equal((await exchange(auth, connector, fake, { code, verifier })).kind, 'OK')
    const again = await exchange(auth, connector, fake, { code, verifier })
    assert.notEqual(again.kind, 'OK', 'a code is spent once used')
    return
  }
  const wrong = await exchange(auth, connector, fake, { code, verifier: 'wrong-verifier' })
  assert.equal(wrong.kind, 'GRANT_REFUSED')
  const used = await exchange(auth, connector, fake, { code, verifier })
  assert.notEqual(used.kind, 'OK', 'a code that failed once is spent')
}

/** The double with another secret for the same app: what a request signed by someone else's keys looks like. */
function wrongApp(fake: OAuthFake): OAuthFake {
  return { ...fake, app: { ...fake.app, clientSecret: 'wrong-secret' } }
}

/** No read carries a secret: the request each probe builds, with the account the sign-in reported. */
async function assertReadsLeakNothing(
  connector: Connector,
  values: readonly string[],
  account: Account,
): Promise<void> {
  for (const operation of [...inProbeOrder(connector), ...(connector.writes ?? [])]) {
    const input = operation.probe(new Map())
    if (input === null) continue
    const text = await textOf(
      toRequest(connector, requestOf(operation, input, account, SENT_AT), 'bearer'),
    )
    for (const value of values)
      assert.ok(!text.includes(value), `${operation.id} leaks a credential value`)
  }
}

/** The authorization page has no secret and the exchange has it. */
async function assertSecretOnlyInExchange(
  auth: OAuth2CodeAuth,
  connector: Connector,
  fake: OAuthFake,
): Promise<void> {
  const { app, redirectUri } = fake
  const page = authorizeUrl(
    auth,
    { clientId: app.clientId, redirectUri, state: 's', challenge: 'c' },
    connector.origin,
  )
  const sent = toRequest(
    connector,
    codeRequest(auth, app, { code: 'c', redirectUri, verifier: 'v' }),
    null,
  )
  const text = await textOf(sent)
  assert.ok(!page.href.includes(app.clientSecret))
  if (auth.token.clientAuth === 'BASIC') {
    assert.equal(sent.headers.get('authorization'), basicOf(app))
    assert.ok(!text.replace(basicOf(app), '').includes(app.clientSecret), 'only in the header')
  } else assert.ok(text.includes(app.clientSecret))
}

/** The secret rides only in the login or the exchange: not in a read and not in the authorization page. */
async function assertNoCredentialLeak(connector: Connector, fake: Fake): Promise<void> {
  const { auth } = connector
  const values = 'credential' in fake ? Object.values(fake.credential) : [fake.app.clientSecret]
  const account = (await signIn(connector, fake))?.account ?? { ref: null }
  await assertReadsLeakNothing(connector, values, account)
  if (auth.kind === 'oauth2_code' && 'app' in fake)
    await assertSecretOnlyInExchange(auth, connector, fake)
  if (auth.kind === 'client_credentials' && 'credential' in fake) {
    const login = await textOf(toRequest(connector, tokenRequest(auth, fake.credential), null))
    for (const value of values) assert.ok(login.includes(value))
  }
}

/** Where a recorded body came from: a file that does not say it could pass for the real service's. */
const Recording = z.looseObject({ writtenFrom: z.enum(['documentation', 'service']) })

/** The bodies not yet heard from the real service: the files that say so, or the double's own reason. */
function unheardOf(recordings: Recordings): string[] {
  if (!(recordings instanceof URL)) {
    const { unrecorded } = z.strictObject({ unrecorded: z.string().min(1) }).parse(recordings)
    return [`written in the double's code: ${unrecorded}`]
  }
  const files = readdirSync(recordings).toSorted()
  assert.notEqual(files.length, 0, `${recordings.pathname} holds no recording`)
  const documented = files.filter((file) => {
    assert.ok(file.endsWith('.json'), `${file} is no recording`)
    const read = Recording.safeParse(JSON.parse(readFileSync(new URL(file, recordings), 'utf8')))
    assert.ok(read.success, `${file} does not say what it was writtenFrom (testing T29)`)
    return read.data.writtenFrom === 'documentation'
  })
  return documented.length === 0
    ? []
    : [`written from the documentation, to record at gate 2: ${documented.join(', ')}`]
}

/** What every connector passes, against its fake, with no network (node:test describe/it). */
export function runConformance(connector: Connector, fake: Fake): void {
  describe(connector.id, () => {
    it('says where each body of the double came from', (t) => {
      const unheard = unheardOf(fake.recordings)
      // Never a silent pass: what the double has not heard from the real service is listed.
      if (unheard.length > 0) t.todo(unheard.join('; '))
    })

    it('declares unique ids, a semver version and a skill under 500 lines', () => {
      assertDeclared(connector)
    })

    it('declares the account, what the catalog shows and where each key comes from', () => {
      assertShown(connector)
    })

    it('gives each operation a class and a probe, and makes each read idempotent', () => {
      for (const operation of inProbeOrder(connector)) {
        assert.ok(OPERATION_CLASSES.includes(operation.class), operation.id)
        assert.equal(typeof operation.probe, 'function', operation.id)
        if (operation.class === 'read') assert.equal(operation.idempotent, true, operation.id)
      }
    })

    it('declares each write as a write that never repeats', () => {
      assertWrites(connector)
    })

    it('reads each recorded refusal and names as fixed only fields of the input', () => {
      assertDeclaredByProvider(connector)
    })

    it('answers each probe, in order, from the sources it declares, with the value its output schema reads from the body', async () => {
      await answerInOrder(connector, fake)
    })

    it('walks every page of each list read of the double through readTablePage, each row once', async () => {
      await assertListsWalk(connector, fake)
    })

    it('reads each column of a treated table from its source, under a name of its own', async () => {
      await assertTreatedColumns(connector, fake)
    })

    it("names in each table's deletes only columns of its double's dictionary", async () => {
      await assertDeletesColumns(connector, fake)
    })

    it('refuses a wrong key at the login', async () => {
      await assertWrongKeyRefused(connector, fake)
    })

    it('puts no credential value in any request but the login', async () => {
      await assertNoCredentialLeak(connector, fake)
    })
  })
}
