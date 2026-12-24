// What the source leaves unsaid is named: each case the second review ran and found silent.
import assert from 'node:assert/strict'
import test from 'node:test'
import type { Connector } from '@conexus/connector-sdk'
import { get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { checkConnector } from '../scripts/rules.ts'
import { reportOf } from '../scripts/verdict.ts'
import {
  copying,
  factsOf,
  paged,
  ROUTE,
  reading,
  said,
  stating,
  TODAY,
  UNPAGED,
} from './check-fixture.ts'
import { meuSistema } from './meu-sistema/definition.ts'
import { apiOf, CURSOR, LIMIT, openApi, query, REQUIRED } from './openapi-fixture.ts'

const Wide = z.object({ limit: z.number().optional(), cursor: z.string().optional() })

test('a page size the source gives no maximum for is named, also when only its prose has one', async () => {
  const prose = { ...query('limit', { type: 'integer' }), description: 'At most 100.' }
  for (const limit of [
    query('limit', { type: 'integer' }),
    prose,
    query('limit', { minimum: 1 }),
  ]) {
    const connector = copying(reading({ input: Wide, ...paged(5000) }))
    assert.deepEqual(await said(connector, factsOf(apiOf([limit, CURSOR]))), [
      'NOT CHECKED registros, table registros: the source states no maximum for "limit"',
    ])
  }
})

test('a page size in a paging this kit does not have is named', async () => {
  const list = { paging: { kind: 'PAGE', page: 'cursor', size: 'limit' }, changed: null }
  const connector = reading({ list: undefined })
  Object.assign(connector.operations[0] ?? {}, { list })
  const kit = await import('@conexus/connector-sdk')
  const judged = await checkConnector(connector, factsOf(), TODAY, {
    ...kit,
    listInputNames: () => ['cursor', 'limit'],
  })
  assert.ok(
    reportOf(judged).lines.includes(
      'NOT CHECKED registros: its largest page: no request with it can be built',
    ),
  )
})

const NESTED = {
  requestBody: {
    content: {
      'application/json': {
        schema: {
          type: 'object',
          properties: {
            limit: { type: 'integer', maximum: 100 },
            cursor: { type: 'string' },
            filter: { type: 'object', properties: { status: { default: 'ACTIVE' } } },
          },
        },
      },
    },
  },
}

test('an object is named with the defaults inside it, sent or not', async () => {
  const facts = factsOf(apiOf([], undefined, NESTED))
  const moved = { ...facts, routes: { 'POST /registros': facts.routes[ROUTE] ?? [] } }
  function sending(more: object): Connector {
    return copying(
      reading({
        request: (input) => ({
          method: 'POST',
          path: '/registros',
          query: {},
          body: { ...Wide.parse(input), ...more },
        }),
      }),
    )
  }
  const inside = 'not read inside: status (default "ACTIVE")'
  const unsent = await said(sending({}), moved)
  const both = `NOT CHECKED registros, table registros: "filter" is not sent and is ${inside}`
  assert.ok(unsent.includes(both))
  const sent = await said(sending({ filter: {} }), moved)
  assert.ok(sent.includes(`NOT CHECKED registros, table registros: "filter" is ${inside}`))
})

test('what the source says or not of an answer is named, part by part', async () => {
  async function answering(answer: object | null) {
    const found = await said(reading(paged(100)), factsOf(apiOf([LIMIT, CURSOR], answer)))
    return found.filter((line) => line.includes('the answer is read'))
  }
  const deep = { properties: { data: { properties: { resultados: { type: 'array' } } } } }
  const by = "NOT CHECKED registros: the answer is read by the connector's code:"
  assert.deepEqual(await answering(deep), [
    `${by} rows "data.resultados", total not in the source, errors 429`,
  ])
  assert.deepEqual(await answering(null), [
    `${by} rows not in the source, total not in the source, errors 429`,
  ])
})

test('a list no paging name matches is named with what the read leaves out', async () => {
  const names = [
    'startingAfter',
    'pageNumber',
    'numero_pagina',
    'start_cursor',
    'page[number]',
    'marker',
    '_page',
    'pageIndex',
  ]
  const connector = reading({ ...UNPAGED, input: z.object({}), request: () => get('/registros') })
  for (const name of names)
    assert.deepEqual(await said(connector, factsOf(apiOf([query(name, {})]))), [
      `NOT CHECKED registros: the source answers a list and no paging parameter was recognised; the read never sends ${name}`,
    ])
  // An answer the file leaves open may hold a list; one that shows none has nothing to page.
  const open = await said(connector, factsOf(apiOf([], { type: 'object' })))
  assert.match(open.join('\n'), /whether the source answers a list, which the read declares/)
  const none = await said(connector, factsOf(apiOf([], { properties: { id: { type: 'string' } } })))
  assert.doesNotMatch(none.join('\n'), /answers a list/)
})

test('a default written only in the prose is named with the other unsent parameters', async () => {
  const prose = { ...query('globais', { type: 'boolean' }), description: 'Defaults to false.' }
  assert.deepEqual(await said(copying(meuSistema), factsOf(openApi([prose, query('q', {})]))), [
    'NOT CHECKED table registros: the source states no default for what it does not send: "q"',
    'NOT CHECKED registros, table registros: "globais" is not sent and its description speaks of a default: read the source',
  ])
})

test('a limit the check does not compare is named by its keyword', async () => {
  const limit = query('limit', { type: 'integer', maximum: 100, multipleOf: 25 })
  assert.deepEqual(await said(meuSistema, factsOf(apiOf([limit, CURSOR]))), [
    'NOT CHECKED registros: the source also limits "limit" by "multipleOf"',
  ])
})

test('a fixed text in the place of a part of the route is shown', async () => {
  const api = apiOf([{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }])
  const facts = factsOf(api)
  const connector = reading({
    ...UNPAGED,
    input: z.object({}),
    request: () => get('/registros/resumo'),
  })
  const byId = { ...facts, routes: { 'GET /registros/{id}': facts.routes[ROUTE] ?? [] } }
  assert.ok(
    (await said(connector, byId)).includes(
      'NOT CHECKED registros: the source states no accepted values for "id = resumo"',
    ),
  )
})

test('a required header or cookie, and what a read never probes, are named', async () => {
  for (const place of ['header', 'cookie']) {
    const asked = { name: 'x-site', in: place, required: true, schema: {} }
    assert.deepEqual(await said(meuSistema, factsOf(openApi([asked]))), [
      `NOT CHECKED registros: the required ${place} "x-site" is not compared`,
    ])
  }
  const unprobed = await said(reading({ probe: () => null }), factsOf())
  assert.ok(
    unprobed.includes('NOT CHECKED registros: its largest page: no request with it can be built'),
  )
  assert.ok(
    unprobed.includes(
      'NOT CHECKED registros: the values of "limit", "cursor": only an input fills them',
    ),
  )
})

test('what a connector declares beside its reads is named', async () => {
  const [registros] = meuSistema.operations
  assert.ok(registros)
  const own = copying(meuSistema)
  assert.ok(own.tables)
  const connector = {
    ...own,
    readDoor: { registros: { ...registros, class: 'read' as const } },
    tables: { ...own.tables, served: { probes: [], reasons: {} } },
  }
  const found = await said(connector, factsOf())
  assert.ok(found.includes('NOT CHECKED registros: not compared: no probe'))
  assert.ok(
    found.includes(
      'NOT CHECKED tables: the reads of "served", which only a copy calls, are not compared',
    ),
  )
})

test('an agent alone never makes a line green', async () => {
  const says = { about: 'parameter' as const, name: 'dono', in: 'query' as const, required: false }
  const facts = stating(factsOf(), [{ says, excerpt: 'dono filters by owner' }])
  const connector = reading({ request: () => get('/registros', { limit: 5, dono: 'eu' }) })
  assert.ok(
    (await said(connector, facts)).includes(
      'NOT CHECKED registros: "dono" is stated by the agent only: "dono filters by owner"',
    ),
  )
})

test("an agent's limit, or its word that there is no list, is shown and never green", async () => {
  const limit = { about: 'parameter' as const, name: 'limit', in: 'query' as const }
  const facts = stating(factsOf(apiOf([query('limit', { type: 'integer' }), CURSOR])), [
    { says: { ...limit, required: false, max: 1000 }, excerpt: 'limit goes to 1,000' },
  ])
  assert.deepEqual(await said(meuSistema, facts), [
    'NOT CHECKED registros: the limit of "limit" is the agent\'s word: "limit goes to 1,000"',
  ])
  const unpaged = reading({ ...UNPAGED, input: z.object({}), request: () => get('/registros') })
  const none = stating(factsOf(apiOf([], null)), [
    { says: { about: 'rows', field: null }, excerpt: 'one record' },
  ])
  assert.match(
    (await said(unpaged, none)).join('\n'),
    /whether the source answers a list, which the read declares it does not page/,
  )
})

test('a reading too old, or dated after today, speaks for nobody', async () => {
  assert.ok(
    (await said(meuSistema, factsOf(), '2027-02-01')).includes(
      'NOT CHECKED registros: source read on 2026-12-24, over 35 days ago: read it again with connector-source',
    ),
  )
  assert.ok(
    (await said(meuSistema, factsOf(), '2026-12-01')).includes(
      'NOT CHECKED registros: a reading of the source: 2026-12-24 is after today',
    ),
  )
})

test('a body, a page size or a read the check cannot see is named', async () => {
  const listed = reading({
    ...UNPAGED,
    input: z.object({}),
    request: () => ({ method: 'GET', path: '/registros', query: {}, body: ['A'] }),
  })
  assert.ok(
    (await said(listed, factsOf(apiOf([])))).includes(
      'NOT CHECKED registros: the body is no object of named fields: it is not compared',
    ),
  )
  const sizeless = reading({ request: () => get('/registros') })
  assert.ok(
    (await said(sizeless, factsOf())).includes(
      'NOT CHECKED registros: the parameter that carries its page size of 100',
    ),
  )
  // Its input takes nothing the check invents, and it has nothing to probe with.
  const closed = reading({
    probe: () => null,
    input: z.object({ q: z.string().regex(/^x$/) }),
    request: () => {
      throw new Error('no such input')
    },
  })
  assert.deepEqual(await said(closed, factsOf()), [
    'NOT CHECKED registros: any request of it: no input builds one',
  ])
})

test('a required parameter only an input fills is named', async () => {
  const Input = z.object({ site: z.string() })
  const connector = reading({
    ...UNPAGED,
    probe: () => null,
    input: Input,
    request: (input) => get('/registros', Input.parse(input)),
  })
  assert.ok(
    (await said(connector, factsOf(apiOf([REQUIRED])))).includes(
      'NOT CHECKED registros: no request with real values shows the required "site"',
    ),
  )
})

test('a header is the same in any case', async () => {
  const header = { name: 'X-Versao', in: 'header', required: true, schema: { enum: ['1'] } }
  const connector = reading({
    ...UNPAGED,
    input: z.object({}),
    request: () => get('/registros', {}, { 'x-versao': '2' }),
  })
  assert.deepEqual(
    (await said(connector, factsOf(apiOf([header])))).filter((line) => line.startsWith('RED')),
    ['RED registros: sends "x-versao" 2, not one of 1'],
  )
})
