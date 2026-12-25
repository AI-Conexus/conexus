// The proof on a login by pasted fields: its sessions, and a network that drops in the middle.
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import test from 'node:test'
import { main } from '../scripts/live.ts'
import { googleDrive } from './google-drive/definition.ts'
import { googleDriveFake } from './google-drive/fake.ts'
import { sankhya } from './sankhya/definition.ts'
import { sankhyaFake } from './sankhya/fake.ts'

/** The Sankhya proof against its double; `broken` drops the network for the requests it picks. */
async function pasted(t: TestContext, broken: (body: string) => boolean = () => false) {
  const fake = sankhyaFake()
  const folder = mkdtempSync(join(tmpdir(), 'live-'))
  const facts = join(folder, 'facts.json')
  writeFileSync(
    facts,
    JSON.stringify({ version: 1, origins: [sankhya.origin], routes: {}, answers: [] }),
  )
  const printed: string[] = []
  t.mock.method(console, 'log', (line: string) => printed.push(line))
  await main([sankhya.id, '--out', join(folder, 'out'), '--facts', facts, '--at', 'v'], {
    connectors: [sankhya],
    reviewed: () => '0123456789abcdef',
    login: { kind: 'credential', credential: fake.credential },
    async fetch(request) {
      if (broken(await request.clone().text())) throw new TypeError('fetch failed')
      return fake.handle(request)
    },
  })
  return { report: printed.join('\n'), open: fake.open(), out: join(folder, 'out') }
}

test('a login by pasted fields signs in, reads, copies its tables, renews and leaves no session', async (t) => {
  const { report, open } = await pasted(t)
  for (const line of [
    'DONE login sankhya: answered',
    'DONE renew sankhya: answered',
    'DONE disconnect sankhya: answered',
  ])
    assert.ok(report.includes(line), line)
  assert.match(
    report,
    /\n {2}NOT PROVED read consultar: \d+ read, no count from the system’s screen/,
  )
  assert.match(report, /\n {2}\S+ \S*( PROVED)? table \S+/)
  assert.equal(open, 0, 'the first key and the renewed one are both logged out')
})

test('a network that drops stops its line, not the proof, and still logs out', async (t) => {
  const { report, open, out } = await pasted(t, (body) => body.includes('TGFVEN'))
  assert.match(report, /NOT PROVED (read|table) \S+: (UNREACHABLE|COPY_SOURCE_UNREACHABLE)/)
  assert.ok(report.includes('DONE disconnect sankhya: answered'), report)
  assert.equal(open, 0)
  assert.ok(readFileSync(join(out, 'observed.json'), 'utf8').includes('UNREACHABLE'))
})

/** The Drive proof against its double; `answer` answers some requests in its place. */
async function driveProof(
  t: TestContext,
  answer: (url: URL) => Response | undefined = () => undefined,
) {
  const fake = googleDriveFake({ redirectUri: 'http://localhost:8765/integrations/return' })
  const folder = mkdtempSync(join(tmpdir(), 'live-'))
  const facts = join(folder, 'facts.json')
  const origins = [
    'https://www.googleapis.com',
    'https://sheets.googleapis.com',
    'https://accounts.google.com',
    'https://oauth2.googleapis.com',
  ]
  writeFileSync(facts, JSON.stringify({ version: 1, origins, routes: {}, answers: [] }))
  const printed: string[] = []
  t.mock.method(console, 'log', (line: string) => printed.push(line))
  const verifier = randomBytes(32).toString('base64url')
  await main([googleDrive.id, '--out', join(folder, 'out'), '--facts', facts, '--at', 'v'], {
    connectors: [googleDrive],
    reviewed: () => '0123456789abcdef',
    login: {
      kind: 'oauth',
      app: fake.app,
      redirectUri: fake.redirectUri,
      verifier,
      challenge: createHash('sha256').update(verifier).digest('base64url'),
      async consent(page) {
        const back = await fake.handle(new Request(page, { redirect: 'manual' }))
        return new URL(back.headers.get('location') ?? '').searchParams.get('code') ?? assert.fail()
      },
    },
    fetch: async (request) => answer(new URL(request.url)) ?? fake.handle(request),
  })
  return printed.join('\n')
}

test('the tables of the account are walked, one a tab of each picked file', async (t) => {
  const report = await driveProof(t)
  assert.match(report, /\n {2}NOT PROVED table t_[0-9a-f]+_\d+: \d+ read, no count/, report)
})

test('a 403 that is the rate when the account is read is not proved, not different', async (t) => {
  const refused = { error: { code: 403, errors: [{ reason: 'userRateLimitExceeded' }] } }
  const report = await driveProof(t, (url) =>
    url.pathname === '/drive/v3/about' ? Response.json(refused, { status: 403 }) : undefined,
  )
  assert.ok(report.includes('NOT PROVED login google-drive: BUSY (403)'), report)
})
