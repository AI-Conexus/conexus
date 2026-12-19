// A table whose next page is the full URL the provider returns (#1671 U4): the pass follows it as it
// came, only to the connector's origin and the route the read declares, and a pass that cannot finish confirms nothing.
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import type {
  Connector,
  Operation,
  ProviderAnswer,
  ProviderRequest,
  TablePageRead,
  TableReadFailed,
} from '@conexus/connectors'
import { CONNECTORS, continued, isOk, nextLinkOf } from '@conexus/connectors'
import { hubspotFake } from '@conexus/connectors/testing'
import { z } from 'zod'
import { cursorLost, repeatsMarker } from './stops.ts'
import type { Double, TapRun } from './test-tap.ts'
import { activated, allLogs, HUBSPOT, lastState, recordsOf, selected, tap } from './test-tap.ts'

const Sent = z.looseObject({ link: z.string().optional() })
const SECRET = 'local-bearer-value'
const ORIGIN = HUBSPOT.origin
const ROUTE = '/crm/v3/objects/deals'
const FIRST = `${ORIGIN}${ROUTE}?limit=2`
const SECOND = `${ORIGIN}${ROUTE}?limit=2&marca=pos%202%2Bx`
const THIRD = `${ORIGIN}${ROUTE}?limit=2&marca=pos%204%2Bx`
const DEALS = [selected('negocios', 'negocios')]

function deal(id: string) {
  return { id, properties: { dealname: `Deal ${id}` } }
}

/** The deals read as a LINK read: the full URL under `paging.next.link`, or, as `viaHeader`, in the `Link` header. */
function linked(viaHeader: boolean): Connector {
  const base = HUBSPOT.operations.find(({ id }) => id === 'negocios') ?? assert.fail()
  const Page = z.looseObject({
    results: z.array(z.record(z.string(), z.unknown())),
    paging: z.looseObject({ next: z.looseObject({ link: z.string() }) }).optional(),
  })
  const operation: Operation<unknown, unknown> = {
    ...base,
    input: z.object({ link: z.string().optional(), limit: z.number().optional() }),
    list: { paging: { kind: 'LINK', link: 'link', limit: 'limit', max: 2 }, changed: null },
    request(input): ProviderRequest {
      const { link, limit } = z
        .object({ link: z.string().optional(), limit: z.number().optional() })
        .parse(input)
      const first: ProviderRequest = {
        method: 'GET',
        path: ROUTE,
        query: { limit: String(limit) },
        body: undefined,
      }
      return continued(first, link)
    },
    answer(answer: ProviderAnswer) {
      if (!isOk(answer.status))
        return {
          kind: answer.status === 403 ? 'REFUSED' : 'UNREADABLE',
          native: { status: answer.status, code: null, message: null, body: answer.body },
        }
      const page = Page.parse(answer.body)
      const next = viaHeader ? nextLinkOf(answer.headers?.link) : page.paging?.next.link
      return {
        kind: 'OK',
        value: {
          linhas: page.results,
          temMais: next !== undefined,
          ...(next === undefined ? {} : { seguinte: next }),
        },
      }
    },
  }
  return {
    ...HUBSPOT,
    operations: HUBSPOT.operations.map((each) => (each.id === 'negocios' ? operation : each)),
  }
}

const CATALOG_AT = CONNECTORS.findIndex(({ id }) => id === HUBSPOT.id)
let viaHeader = false

beforeEach(() => {
  viaHeader = false
})
afterEach(() => {
  Reflect.set(CONNECTORS, CATALOG_AT, HUBSPOT)
})

/** The catalog answers to `hubspot` with the LINK read, and the provider is a script of pages by URL. */
async function walk(pages: Readonly<Record<string, unknown>>, secret: string = SECRET) {
  Reflect.set(CONNECTORS, CATALOG_AT, linked(viaHeader))
  const double: Double = { connector: HUBSPOT, fake: hubspotFake(), secret: { access: secret } }
  const asked: string[] = []
  const run = await tap(double, {
    streams: DEALS,
    whole: ['negocios'],
    async fetch(request) {
      asked.push(request.url)
      assert.equal(request.headers.get('authorization'), `Bearer ${secret}`)
      const page = pages[request.url]
      if (page === 403) return Response.json({ message: 'no' }, { status: 403 })
      if (page === undefined || typeof page !== 'object' || page === null)
        return Response.json({ message: 'no page' }, { status: 404 })
      const { link, ...body } = Sent.parse(page)
      return Response.json(
        viaHeader || link === undefined ? body : { ...body, paging: { next: { link } } },
        viaHeader && link !== undefined
          ? { headers: { link: `<${link}>; rel="next"` } }
          : undefined,
      )
    },
  })
  return { run, asked }
}

function ids(run: TapRun) {
  return recordsOf(run, 'negocios').map((row) => row.id)
}

test('two pages are read by the link the first gave, as it came, and the run confirms the end', async () => {
  const { run, asked } = await walk({
    [FIRST]: { results: [deal('1'), deal('2')], link: SECOND },
    [SECOND]: { results: [deal('3')] },
  })
  assert.equal(run.code, 0, JSON.stringify(run.result))
  assert.deepEqual(ids(run), ['1', '2', '3'])
  assert.deepEqual(asked, [FIRST, SECOND])
  assert.equal(activated(run, 'negocios').length, 1)
})

test('the Link header names the next page as well as the body does', async () => {
  viaHeader = true
  const { run, asked } = await walk({
    [FIRST]: { results: [deal('1'), deal('2')], link: SECOND },
    [SECOND]: { results: [deal('3')] },
  })
  assert.equal(run.code, 0, JSON.stringify(run.result))
  assert.deepEqual(ids(run), ['1', '2', '3'])
  assert.deepEqual(asked, [FIRST, SECOND])
  assert.equal(activated(run, 'negocios').length, 1)
})

test('an empty page that carries a link goes on', async () => {
  const { run } = await walk({
    [FIRST]: { results: [deal('1'), deal('2')], link: SECOND },
    [SECOND]: { results: [], link: THIRD },
    [THIRD]: { results: [deal('5')] },
  })
  assert.equal(run.code, 0, JSON.stringify(run.result))
  assert.deepEqual(ids(run), ['1', '2', '5'])
  assert.equal(activated(run, 'negocios').length, 1)
})

test('a second page the provider refuses leaves the first in staging and confirms nothing', async () => {
  const { run, asked } = await walk({
    [FIRST]: { results: [deal('1'), deal('2')], link: SECOND },
    [SECOND]: 403,
  })
  assert.equal(run.code, 1)
  assert.deepEqual(ids(run), ['1', '2'])
  assert.deepEqual(asked, [FIRST, SECOND])
  assert.equal(activated(run, 'negocios').length, 0)
})

test('a link to another origin, another route or another scheme is never sent, and nothing is confirmed', async () => {
  for (const link of [
    'https://evil.test/crm/v3/objects/deals?marca=1',
    `${ORIGIN}/crm/v3/objects/contacts?marca=1`,
    `${ORIGIN.replace('https', 'http')}${ROUTE}?marca=1`,
    `https://user:pass@${new URL(ORIGIN).host}${ROUTE}?marca=1`,
  ]) {
    const { run, asked } = await walk({ [FIRST]: { results: [deal('1'), deal('2')], link } })
    assert.equal(run.code, 1, link)
    assert.deepEqual(asked, [FIRST], link)
    assert.equal(activated(run, 'negocios').length, 0, link)
    assert.ok(!allLogs(run).includes(SECRET))
  }
})

test('a link that names the page just read stops the table, and so does one that returns to an earlier page', async () => {
  const same = await walk({
    [FIRST]: { results: [deal('1'), deal('2')], link: SECOND },
    [SECOND]: { results: [deal('3'), deal('4')], link: SECOND },
  })
  assert.equal(same.run.code, 1)
  assert.deepEqual(ids(same.run), ['1', '2'])
  assert.equal(activated(same.run, 'negocios').length, 0)
  const cycle = await walk({
    [FIRST]: { results: [deal('1'), deal('2')], link: SECOND },
    [SECOND]: { results: [deal('3'), deal('4')], link: THIRD },
    [THIRD]: { results: [deal('5'), deal('6')], link: SECOND },
  })
  assert.equal(cycle.run.code, 1)
  assert.deepEqual(cycle.asked, [FIRST, SECOND, THIRD])
  assert.equal(activated(cycle.run, 'negocios').length, 0)
})

test('a credential inside a link is replaced like any other text, and no output keeps it', async () => {
  const leaked = `${ORIGIN}${ROUTE}?limit=2&marca=${SECRET}`
  const { run, asked } = await walk({
    [FIRST]: { results: [deal('1'), deal('2')], link: leaked },
  })
  assert.ok(asked.every((url) => !url.includes(SECRET) || url === FIRST))
  assert.ok(!JSON.stringify(run.lines).includes(SECRET))
  assert.ok(!JSON.stringify(run.result).includes(SECRET))
  assert.ok(!allLogs(run).includes(SECRET))
  assert.ok(!JSON.stringify(lastState(run)).includes(SECRET))
  assert.equal(activated(run, 'negocios').length, 0)
})

test('a header that carries the credential reaches the pass with it replaced, and no output keeps it', async () => {
  viaHeader = true
  const leaked = `${ORIGIN}${ROUTE}?limit=2&marca=${SECRET}`
  const { run, asked } = await walk({
    [FIRST]: { results: [deal('1'), deal('2')], link: leaked },
  })
  assert.ok(asked.every((url) => !url.includes(SECRET) || url === FIRST))
  assert.ok(!JSON.stringify(run.lines).includes(SECRET))
  assert.ok(!JSON.stringify(run.result).includes(SECRET))
  assert.ok(!allLogs(run).includes(SECRET))
  assert.ok(!JSON.stringify(lastState(run)).includes(SECRET))
  assert.equal(activated(run, 'negocios').length, 0)
})

function pageTo(link: string): Extract<TablePageRead, { kind: 'PAGE' }> {
  return { kind: 'PAGE', rows: [], next: { kind: 'LINK', link, rows: 1 } }
}

test('a resumed pass that asks the link the page names again repeats its marker; another link does not', () => {
  assert.equal(repeatsMarker(pageTo(SECOND), { kind: 'LINK', link: SECOND, rows: 1 }), true)
  assert.equal(repeatsMarker(pageTo(THIRD), { kind: 'LINK', link: SECOND, rows: 1 }), false)
  assert.equal(repeatsMarker(pageTo(SECOND), null), false)
  assert.equal(repeatsMarker(pageTo(SECOND), { kind: 'OFFSET', offset: 2, rows: 1 }), false)
})

test('a link the source refuses or cannot be read from serves no later round; one the source cannot reach does', () => {
  const at = { kind: 'LINK', link: SECOND, rows: 1 } as const
  function failed(code: TableReadFailed['code']): TableReadFailed {
    return {
      kind: 'FAILED',
      code,
      system: null,
      waitMs: null,
      smaller: false,
      rows: null,
      bodyBytes: null,
    }
  }
  assert.equal(cursorLost(failed('COPY_SOURCE_UNREADABLE'), at), true)
  assert.equal(cursorLost(failed('COPY_SOURCE_REFUSED'), at), true)
  assert.equal(cursorLost(failed('COPY_SOURCE_UNREACHABLE'), at), false)
  assert.equal(cursorLost(failed('COPY_SOURCE_UNREADABLE'), null), false)
})
