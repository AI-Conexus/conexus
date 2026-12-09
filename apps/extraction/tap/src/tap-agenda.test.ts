// What a pass does with what changed (#1350): an operation's table, read from Agenda Google's double,
// and the stops that hold for every source.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { googleAgendaFake } from '@conexus/connectors/testing'
import type { TapState } from './messages.ts'
import type { TapRun } from './test-tap.ts'
import {
  activated,
  googleAgendaDouble,
  lastState,
  recordsOf,
  sankhyaDouble,
  selected,
  tap,
} from './test-tap.ts'

const EVENTOS = [selected('eventos', 'eventos')]
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
/** After every change the recorded calendar holds. */
const FIRST = Date.parse('2026-12-08T12:00:00Z')

/** One double and the rounds over it, each at its own instant. */
async function calendar() {
  let at = FIRST
  const fake = googleAgendaFake({ now: () => at })
  const double = await googleAgendaDouble(fake)
  function round(
    now: number,
    a: Readonly<{ state?: TapState; fetch?: (request: Request) => Promise<Response> }> = {},
  ): Promise<TapRun> {
    at = now
    return tap(double, { streams: EVENTOS, now, ...a })
  }
  return { fake, round }
}

function ids(run: TapRun) {
  return recordsOf(run, 'eventos').map((row) => row.id)
}

function point(run: TapRun) {
  return lastState(run).bookmarks.eventos?.replication_key_value
}

function minutesBefore(now: number, minutes = 10) {
  return new Date(now - minutes * MINUTE).toISOString()
}

test('a primeira rodada lê tudo e guarda o instante em que foi planejada, menos 10 minutos', async () => {
  const { round } = await calendar()
  const first = await round(FIRST)
  assert.equal(recordsOf(first, 'eventos').length, 8)
  assert.equal(activated(first, 'eventos').length, 1)
  assert.equal(point(first), minutesBefore(FIRST))
})

test('a rodada sem mudança lê 0 linhas, e depois de 35 dias parada a agenda segue copiando', async () => {
  const { round } = await calendar()
  let last = await round(FIRST)
  for (let day = 1; day <= 35; day++) {
    last = await round(FIRST + day * DAY, { state: lastState(last) })
    assert.deepEqual([last.code, ids(last)], [0, []], `dia ${day}`)
    assert.equal(activated(last, 'eventos').length, 0, `dia ${day}`)
  }
  assert.equal(point(last), minutesBefore(FIRST + 35 * DAY))
})

test('o evento mudado durante a passada, numa página já lida, chega na rodada seguinte', async () => {
  const { fake, round } = await calendar()
  fake.switches.pageRows = 3
  const [early, ...rest] = ids(await round(FIRST)).map(String)
  const late = rest.at(-1)
  assert.ok(early !== undefined && late !== undefined)
  let pages = 0
  const during = await round(FIRST + DAY, {
    async fetch(request) {
      const answer = await fake.handle(request)
      pages += 1
      if (pages === 1) {
        // The one already read changes, then one of a page still to come.
        fake.write({ id: early, status: 'cancelled' }, FIRST + DAY + 1_000)
        fake.write({ id: late, status: 'confirmed' }, FIRST + DAY + 2_000)
      }
      return answer
    },
  })
  assert.equal(during.code, 0)
  const next = await round(FIRST + DAY + 60 * MINUTE, { state: lastState(during) })
  assert.deepEqual(ids(next).sort(), [early, late].sort())
})

test('a passada parada no meio segue depois e guarda o instante em que começou', async () => {
  const { fake, round } = await calendar()
  fake.switches.pageRows = 3
  const whole = await round(FIRST)
  const middle = whole.messages.find(({ type }) => type === 'STATE') ?? assert.fail()
  const resumed = await round(FIRST + DAY, {
    state: lastState({ ...whole, messages: [middle] }),
  })
  assert.equal(ids(resumed).length, 5)
  assert.equal(point(resumed), minutesBefore(FIRST))
})

test('a cópia parada 40 dias lê tudo de novo e completa', async () => {
  const { round } = await calendar()
  const first = await round(FIRST)
  const back = await round(FIRST + 40 * DAY, { state: lastState(first) })
  assert.equal(back.code, 0)
  assert.deepEqual(ids(back), ids(first))
  assert.equal(activated(back, 'eventos').length, 1)
  assert.equal(point(back), minutesBefore(FIRST + 40 * DAY))
})

function gone() {
  return Response.json({ error: { code: 410 } }, { status: 410 })
}

test('a releitura inteira depois do 410 que volta vazia não guarda ponto, e a rodada seguinte lê tudo', async () => {
  const { fake, round } = await calendar()
  const first = await round(FIRST)
  const empty = await round(FIRST + 40 * DAY, {
    state: lastState(first),
    fetch: async (request) =>
      new URL(request.url).searchParams.has('updatedMin')
        ? fake.handle(request)
        : Response.json({ items: [] }),
  })
  assert.deepEqual([empty.code, ids(empty), activated(empty, 'eventos').length], [0, [], 1])
  assert.equal(point(empty), undefined)
  const next = await round(FIRST + 41 * DAY, { state: lastState(empty) })
  assert.deepEqual([ids(next), activated(next, 'eventos').length], [ids(first), 1])
})

test('o 410 numa leitura inteira falha a tabela', async () => {
  const { round } = await calendar()
  const whole = await round(FIRST, { fetch: async () => gone() })
  assert.equal(whole.code, 1)
  assert.partialDeepStrictEqual(whole.result, { code: 'COPY_SOURCE_UNREADABLE', table: 'eventos' })
})

test('só o 410 na primeira página do que mudou relê tudo: depois dela, ou outro erro, falha', async () => {
  const { fake, round } = await calendar()
  fake.switches.pageRows = 3
  const first = await round(FIRST)
  for (const [at, id] of ids(first).entries()) fake.write({ id: String(id) }, FIRST + DAY + at)
  for (const [what, status, from] of [
    ['410 na segunda página', 410, 2],
    ['400 na primeira', 400, 1],
  ] as const) {
    const asked: URL[] = []
    const run = await round(FIRST + 2 * DAY, {
      state: lastState(first),
      async fetch(request) {
        asked.push(new URL(request.url))
        return asked.length >= from ? Response.json({}, { status }) : fake.handle(request)
      },
    })
    assert.equal(run.code, 1, what)
    assert.equal(asked.length, from, what)
    assert.ok(
      asked.every((url) => url.searchParams.has('updatedMin')),
      `${what}: sem releitura inteira`,
    )
  }
})

test('o cancelado sem `updated` chega como linha cancelada, com o resto vazio', async () => {
  const { fake, round } = await calendar()
  const first = await round(FIRST)
  const [id] = ids(first)
  fake.write({ id: String(id), status: 'cancelled' }, FIRST + 30 * MINUTE)
  const next = await round(FIRST + 60 * MINUTE, { state: lastState(first) })
  const [row, ...others] = recordsOf(next, 'eventos')
  assert.deepEqual(others, [])
  assert.deepEqual(
    [row?.id, row?.status, row?.updated, row?.summary, row?.start_at],
    [id, 'cancelled', null, null, null],
  )
})

test('a marca de página repetida falha a tabela em vez de pedir páginas sem fim', async () => {
  const { round } = await calendar()
  let asked = 0
  const run = await round(FIRST, {
    async fetch() {
      asked += 1
      assert.ok(asked <= 3, 'the pass asks for pages without end')
      return Response.json({ items: [], nextPageToken: 'a-mesma' })
    },
  })
  assert.equal(run.code, 1)
  assert.equal(asked, 2)
  assert.partialDeepStrictEqual(run.result, {
    code: 'COPY_SOURCE_UNREADABLE',
    table: 'eventos',
    system: { status: 200, code: 'PAGE_MARKER_REPEATED' },
  })
})

test('a página vazia com uma marca nova não encerra a leitura', async () => {
  const { fake, round } = await calendar()
  let asked = 0
  const run = await round(FIRST, {
    async fetch(request) {
      asked += 1
      if (asked > 2) {
        // The double knows only its own markers: past the empty pages, its list from the start.
        const url = new URL(request.url)
        url.searchParams.delete('pageToken')
        return fake.handle(new Request(url, request))
      }
      return Response.json({ items: [], nextPageToken: `vazia-${asked}` })
    },
  })
  assert.equal(run.code, 0)
  assert.equal(ids(run).length, 8)
})

test('o 410 numa leitura inteira que parte da data falha, sem replanejar para sempre', async () => {
  const double = sankhyaDouble()
  let calls = 0
  const run = await tap(double, {
    streams: [selected('TGFITE', 'itens')],
    startDate: '2026-10-20',
    async fetch(request) {
      if (new URL(request.url).pathname === '/authenticate') return double.fake.handle(request)
      calls += 1
      assert.ok(calls < 10, 'the pass plans the same read without end')
      const page = (await request.clone().text()).includes('FETCH NEXT')
      return page ? new Response('{}', { status: 410 }) : double.fake.handle(request)
    },
  })
  assert.equal(run.code, 1)
  assert.partialDeepStrictEqual(run.result, { table: 'itens', system: { status: 410 } })
  assert.equal(calls, 5, 'the dictionary, the ceiling, the count, the one page and the logout')
})

test('a passada parada entre páginas por mais de um mês solta a marca e relê tudo', async () => {
  const { fake, round } = await calendar()
  fake.switches.pageRows = 3
  const first = await round(FIRST)
  for (const [at, id] of ids(first).entries()) fake.write({ id: String(id) }, FIRST + DAY + at)
  let calls = 0
  const stopped = await round(FIRST + 2 * DAY, {
    state: lastState(first),
    async fetch(request) {
      calls += 1
      return calls === 1 ? fake.handle(request) : new Response('{}', { status: 503 })
    },
  })
  const later = await round(FIRST + 42 * DAY, { state: lastState(stopped) })
  assert.equal(later.code, 1)
  const again = await round(FIRST + 43 * DAY, { state: lastState(later) })
  assert.equal(again.code, 0)
  assert.deepEqual(ids(again).sort(), ids(first).sort())
})

test('a marca repetida não fica guardada: a rodada seguinte recomeça do ponto salvo', async () => {
  const { fake, round } = await calendar()
  function old(request: Request): boolean {
    return new URL(request.url).searchParams.get('pageToken') === 'marca-velha'
  }
  const repeated = await round(FIRST, {
    fetch: async () => Response.json({ items: [], nextPageToken: 'marca-velha' }),
  })
  assert.equal(repeated.code, 1)
  const healthy = await round(FIRST + 60 * 60_000, {
    state: lastState(repeated),
    fetch: async (request) =>
      old(request) ? new Response('{}', { status: 400 }) : fake.handle(request),
  })
  assert.equal(healthy.code, 0)
  assert.ok(ids(healthy).length > 0)
})

test('a marca que o sistema passou a recusar é solta; a de uma falha de rede fica', async () => {
  const { fake, round } = await calendar()
  fake.switches.pageRows = 3
  const asked: (string | null)[] = []
  function answering(status: number | null) {
    return async (request: Request) => {
      const marker = new URL(request.url).searchParams.get('pageToken')
      asked.push(marker)
      return marker === null || status === null
        ? fake.handle(request)
        : new Response('{}', { status })
    }
  }
  const down = await round(FIRST, { fetch: answering(503) })
  const marker = asked.at(-1)
  asked.length = 0
  const refused = await round(FIRST + DAY, { state: lastState(down), fetch: answering(400) })
  assert.deepEqual([refused.code, asked], [1, [marker]], 'retomou da marca guardada')
  asked.length = 0
  const again = await round(FIRST + 2 * DAY, { state: lastState(refused), fetch: answering(null) })
  assert.deepEqual([again.code, asked[0]], [0, null], 'recomeçou do início')
})

test('a página vazia sem marca encerra a leitura', async () => {
  const { round } = await calendar()
  let asked = 0
  const run = await round(FIRST, {
    async fetch() {
      asked += 1
      return Response.json({ items: [] })
    },
  })
  assert.deepEqual([run.code, asked, ids(run)], [0, 1, []])
})
