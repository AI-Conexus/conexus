// `connector-live`, the proof on the real system, run here against the template's double: what it
// calls, what it says of each line, and what it never prints or keeps.
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import test from 'node:test'
import type { Connector } from '@conexus/connector-sdk'
import { get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { assertReviewed, main } from '../scripts/live.ts'
import type { Login } from '../scripts/live-run.ts'
import { copying, paged as pagedBy, reading, TABLE } from './check-fixture.ts'
import { meuSistema } from './meu-sistema/definition.ts'
import { meuSistemaFake } from './meu-sistema/fake.ts'
import { sankhya } from './sankhya/definition.ts'
import { sankhyaFake } from './sankhya/fake.ts'

const ORIGINS = ['https://api.meu-sistema.invalid', 'https://login.meu-sistema.invalid']

const Input = z.object({
  limit: z.number().int().min(1).max(100).optional(),
  cursor: z.string().optional(),
  situacao: z.enum(['ATIVO', 'INATIVO']).optional(),
  nome: z.string().optional(),
})

/** The template read two rows a page, so its three rows take two, with two filters to use. */
const paged = copying(
  reading({
    input: Input,
    probe: () => ({ limit: 2 }),
    request(input) {
      const { limit, cursor, situacao, nome } = Input.parse(input)
      return get('/registros', { limit, cursor, situacao, nome })
    },
  }),
)

type Run = Readonly<{ code: number; printed: string; asked: URL[]; out: string }>

async function live(
  t: TestContext,
  a: Readonly<{
    connector?: Connector
    args?: readonly string[]
    origins?: readonly string[]
    out?: string
    // Scripted pages of rows, in place of the double's, by the cursor asked.
    pages?: Readonly<Record<string, object>>
    // Answers some requests in place of the double and the pages.
    answer?: (url: URL) => Response | undefined
  }> = {},
): Promise<Run> {
  const connector = a.connector ?? paged
  const folder = mkdtempSync(join(tmpdir(), 'live-'))
  const out = a.out ?? join(folder, 'out')
  const facts = join(folder, 'facts.json')
  writeFileSync(
    facts,
    JSON.stringify({ version: 1, origins: a.origins ?? ORIGINS, routes: {}, answers: [] }),
  )
  const fake = meuSistemaFake({ redirectUri: 'http://localhost:8765/integrations/return' })
  const verifier = randomBytes(32).toString('base64url')
  const login: Login = {
    kind: 'oauth',
    app: fake.app,
    redirectUri: fake.redirectUri,
    verifier,
    challenge: createHash('sha256').update(verifier).digest('base64url'),
    async consent(page) {
      const back = await fake.handle(new Request(page, { redirect: 'manual' }))
      return new URL(back.headers.get('location') ?? '').searchParams.get('code') ?? assert.fail()
    },
  }
  const printed: string[] = []
  const asked: URL[] = []
  t.mock.method(console, 'log', (line: string) => printed.push(line))
  const code = await main(
    [connector.id, '--out', out, '--facts', facts, ...(a.args ?? ['--at', 'reviewed'])],
    {
      connectors: [connector],
      reviewed: () => '0123456789abcdef',
      login,
      async fetch(request) {
        const url = new URL(request.url)
        asked.push(url)
        const page = a.pages?.[url.searchParams.get('cursor') ?? '']
        if (url.pathname !== '/registros') return fake.handle(request)
        return a.answer?.(url) ?? (page === undefined ? fake.handle(request) : Response.json(page))
      },
    },
  )
  return { code, printed: printed.join('\n'), asked, out }
}

function linesOf({ printed }: Run): string[] {
  return printed.split('\n').filter((line) => line.startsWith('  '))
}

test('each read goes to its second page, each filter and table is used, and no value is printed', async (t) => {
  const run = await live(t, { args: ['--at', 'reviewed', '--screen', 'table.registros=3'] })
  assert.equal(run.code, 0, run.printed)
  assert.deepEqual(linesOf(run), [
    '  DONE login meu-sistema: answered',
    '  NOT PROVED read registros: 3 read, no count from the system’s screen',
    '  NOT PROVED filter registros.situacao: answered: what it filtered is not compared',
    '  NOT PROVED filter registros.nome: no value to send: --filter registros.nome=<value>',
    '  EQUAL table registros: 3 read, 3 on the screen',
    '  DONE renew meu-sistema: answered',
    '  NOT PROVED disconnect meu-sistema: the connector declares none',
  ])
  const reads = run.asked.filter(({ pathname }) => pathname === '/registros')
  assert.deepEqual(
    reads.slice(0, 2).map(({ search }) => search),
    ['?limit=2', '?limit=2&cursor=2'],
  )
  assert.ok(reads.some(({ searchParams }) => searchParams.get('situacao') === 'ATIVO'))
  assert.ok(!reads.some(({ searchParams }) => searchParams.has('nome')))
  const bodies = readdirSync(join(run.out, 'bodies')).map((file) =>
    readFileSync(join(run.out, 'bodies', file), 'utf8'),
  )
  assert.ok(bodies.length >= 4, 'the real bodies are kept outside the repository')
  assert.ok(!bodies.some((body) => body.includes('access_token')), 'never a login answer')
  const rows = z
    .array(z.object({ id: z.string(), nome: z.string() }))
    .parse(JSON.parse(bodies[0] ?? '').body.items)
  const observed = readFileSync(join(run.out, 'observed.json'), 'utf8')
  // The ids are single digits, which the counts hold too: the names are the values to look for.
  for (const { nome } of rows) {
    assert.ok(!run.printed.includes(nome), `${nome} was printed`)
    assert.ok(!observed.includes(nome), `${nome} was kept beside the counts`)
  }
})

test('a count that differs from the screen is different, and judging again calls nothing', async (t) => {
  const first = await live(t)
  assert.equal(first.code, 0)
  const again = await live(t, {
    out: first.out,
    args: ['--screen', 'table.registros=4', '--screen', 'read.registros=3'],
  })
  assert.equal(again.code, 1)
  assert.deepEqual(again.asked, [])
  assert.ok(again.printed.includes('DIFFERENT table registros: 3 read, 4 on the screen'))
  assert.ok(again.printed.includes('EQUAL read registros: 3 read, 3 on the screen'))
  await assert.rejects(
    live(t, { out: first.out, args: ['--screen', 'table.outra=1'] }),
    /--screen names nothing the proof read: table\.outra/,
  )
})

test('a list with no second page, and an empty table, are not proved', async (t) => {
  const run = await live(t, { connector: copying(reading({ probe: () => ({ limit: 5 }) })) })
  assert.ok(run.printed.includes('NOT PROVED read registros: 3 rows and no second page'))
})

/** Two rows a page, copied as a table with its name column. */
const named = copying(reading({ ...pagedBy(2), probe: () => ({ limit: 2 }) }), {
  ...TABLE,
  columns: {
    kind: 'DECLARED',
    columns: [
      { name: 'id', type: 'text', path: 'id', description: null },
      { name: 'nome', type: 'text', path: 'nome', description: null },
    ],
  },
})

function row(id: string, nome: string) {
  return { id, nome }
}

test('a table is copied to its last page and counted by key, as the lake keeps it', async (t) => {
  const again = {
    '': { items: [row('a', 'um'), row('b', 'dois')], next: '2' },
    '2': { items: [row('b', 'dois'), row('c', 'tres')] },
  }
  const run = await live(t, { connector: named, pages: again })
  assert.ok(run.printed.includes('table registros: 3 read'), run.printed)
  const changed = { ...again, '2': { items: [row('b', 'outro'), row('c', 'tres')] } }
  const other = await live(t, { connector: named, pages: changed })
  assert.ok(
    other.printed.includes('DIFFERENT table registros: one key came with two different rows'),
    other.printed,
  )
  assert.equal(other.code, 1)
})

/** A read that brings a next page only when its first call says `scan`, as Mercado Livre's lists. */
const scanned = reading({
  input: z.object({
    limit: z.number().int().optional(),
    cursor: z.string().optional(),
    scan: z.boolean().optional(),
  }),
  probe: () => ({ limit: 2 }),
  list: {
    paging: {
      kind: 'CURSOR',
      cursor: 'cursor',
      limit: 'limit',
      max: 2,
      start: { scan: true },
      ttlMs: 1,
    },
    changed: null,
  },
  request(input) {
    const { limit, cursor, scan } = Object(input)
    return get('/registros', { limit, cursor, scan })
  },
})

test('the first page is asked as the kit asks it, with what the paging starts with', async (t) => {
  const pages = {
    '': { items: [row('a', 'um'), row('b', 'dois')], next: '2' },
    '2': { items: [row('c', 'tres')] },
  }
  const run = await live(t, {
    connector: scanned,
    answer: (url) =>
      url.searchParams.has('cursor') || url.searchParams.get('scan') === 'true'
        ? undefined
        : Response.json({ items: pages[''].items }),
    pages,
  })
  assert.ok(run.printed.includes('NOT PROVED read registros: 3 read, no count'), run.printed)
  assert.equal(run.code, 0)
})

test('a list with more to come is never equal, and a count given for it is refused', async (t) => {
  const connector = reading({ ...pagedBy(1), probe: () => ({ limit: 1 }) })
  const run = await live(t, { connector })
  assert.ok(
    run.printed.includes('NOT PROVED read registros: 2 rows answered and more follow'),
    run.printed,
  )
  await assert.rejects(
    live(t, { connector, args: ['--at', 'reviewed', '--screen', 'read.registros=999'] }),
    /--screen on a line that no count is compared with: read\.registros/,
  )
})

test('a person’s value is what a filter is asked with', async (t) => {
  const run = await live(t, { args: ['--at', 'reviewed', '--filter', 'registros.nome=abc'] })
  assert.ok(run.printed.includes('NOT PROVED filter registros.nome: answered'), run.printed)
  assert.ok(run.asked.some(({ searchParams }) => searchParams.get('nome') === 'abc'))
})

test('nothing is sent to an address facts.json does not allow', async (t) => {
  for (const origins of [ORIGINS.slice(0, 1), ORIGINS.slice(1)]) {
    const asked: string[] = []
    t.mock.method(globalThis, 'fetch', async (request: Request) => {
      asked.push(request.url)
      return new Response(null, { status: 500 })
    })
    await assert.rejects(live(t, { origins }), /is not an address facts\.json allows/)
    assert.deepEqual(asked, [])
  }
})

test('it runs only on the reviewed commit, with nothing uncommitted', () => {
  function git(head: string, status: string) {
    return (...args: string[]) =>
      args[0] === 'status' ? status : args.includes('HEAD') ? head : 'aaa'
  }
  assert.equal(assertReviewed('v', git('aaa', '')), 'aaa')
  assert.throws(() => assertReviewed('v', git('bbb', '')), /the proof runs on the reviewed commit/)
  assert.throws(() => assertReviewed('v', git('aaa', ' M x')), /nothing uncommitted/)
})

test('the bodies and the keys never sit inside the repository, and a bad keys file is not quoted', async (t) => {
  const inside = new URL('./never-written', import.meta.url).pathname
  await assert.rejects(live(t, { out: inside }), /--out must be outside the repository/)
  const folder = mkdtempSync(join(tmpdir(), 'keys-'))
  const keys = join(folder, 'keys.json')
  writeFileSync(keys, '{"meu-sistema": {"clientSecret": "valor-secreto-123" oops')
  const args = [meuSistema.id, '--out', folder, '--at', 'x', '--keys', keys]
  const facts = join(folder, 'facts.json')
  writeFileSync(facts, JSON.stringify({ version: 1, origins: ORIGINS, routes: {}, answers: [] }))
  await assert.rejects(
    main([...args, '--facts', facts], { connectors: [meuSistema], reviewed: () => 'abc' }),
    (error: Error) => {
      assert.match(error.message, /is not the file meu-sistema's login takes/)
      assert.ok(!error.message.includes('valor-secreto'))
      return true
    },
  )
})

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
