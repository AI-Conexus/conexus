import assert from 'node:assert/strict'
import test from 'node:test'
import type { TableReach } from '@conexus/connector-sdk'
import {
  authorizeUrl,
  copiedDeclarationOf,
  discoverTables,
  requestOf,
  sourceOf,
  withAccountTables,
} from '@conexus/connector-sdk'
import { runConformance, tableReachOf, walkTable } from '@conexus/connector-sdk/testing'
import { googleAnalytics } from './definition.ts'
import { googleAnalyticsFake } from './fake.ts'
import { propriedades } from './operations/propriedades.ts'
import { canais, paginas, visaoGeral } from './operations/relatorios.ts'

runConformance(googleAnalytics, googleAnalyticsFake())

async function accountReach(fake = googleAnalyticsFake()) {
  const found = await withAccountTables(await tableReachOf(googleAnalytics, fake))
  assert.ok(!('kind' in found), JSON.stringify(found))
  return found
}

/** The rows the copy reads of the table with this label. */
async function copied(reach: TableReach, label: string) {
  const listed = await discoverTables(reach)
  const found = listed.find(({ declaration }) => declaration.label['pt-BR'] === label)
  assert.ok(found?.columns, label)
  return walkTable(reach, found.declaration, { kind: 'ALL' }, found.columns)
}

test('the login asks the read scope of Analytics alone, and no copy takes it yet', () => {
  assert.equal(googleAnalytics.auth.kind, 'oauth2_code')
  if (googleAnalytics.auth.kind !== 'oauth2_code') return
  const url = authorizeUrl(googleAnalytics.auth, {
    clientId: 'c',
    redirectUri: 'https://hub.exemplo.test/integrations/return',
    state: 's',
    challenge: 'x',
  })
  assert.equal(
    url.searchParams.get('scope'),
    'openid email https://www.googleapis.com/auth/analytics.readonly',
  )
  assert.equal(googleAnalytics.auth.credentialClass, 'EXCLUSIVE')
})

test('the properties are those of every account, an account with none left out', () => {
  const answered = propriedades.answer({
    status: 200,
    body: {
      accountSummaries: [
        { displayName: 'A', propertySummaries: [{ property: 'properties/1', displayName: 'S' }] },
        { displayName: 'B' },
      ],
      nextPageToken: 'p',
    },
  })
  assert.deepEqual(answered.kind === 'OK' && answered.value, {
    linhas: [{ propriedade: '1', nome: 'S', conta: 'A' }],
    temMais: true,
    seguinte: 'p',
  })
  const asked = requestOf(propriedades, { cursor: 'p' }, { ref: null }, new Date())
  assert.deepEqual([asked.to, asked.query], ['admin', { pageSize: '200', pageToken: 'p' }])
})

test('a report asks its own metrics of whole days, in one order, one row past the page', () => {
  const asked = requestOf(canais, { propriedade: '1234' }, { ref: null }, new Date())
  assert.equal(asked.to, 'data')
  assert.equal(asked.path, '/v1beta/properties/1234:runReport')
  assert.deepEqual(asked.body, {
    dimensions: [{ name: 'date' }, { name: 'sessionDefaultChannelGroup' }],
    metrics: [{ name: 'sessions' }, { name: 'totalUsers' }, { name: 'keyEvents' }],
    dateRanges: [{ startDate: '480daysAgo', endDate: 'yesterday' }],
    orderBys: [
      { dimension: { dimensionName: 'date' } },
      { dimension: { dimensionName: 'sessionDefaultChannelGroup' } },
    ],
    keepEmptyRows: false,
    offset: '0',
    limit: '1001',
  })
  const chosen = { propriedade: '1', inicio: '2026-01-01', fim: '2026-01-31', offset: 1000 }
  assert.partialDeepStrictEqual(requestOf(paginas, chosen, { ref: null }, new Date()).body, {
    dateRanges: [{ startDate: '2026-01-01', endDate: '2026-01-31' }],
    offset: '1000',
  })
})

test('a property number that would leave its path is refused before anything is asked', () => {
  for (const propriedade of ['1/../2', 'properties/1', '1?x=1', ''])
    assert.equal(visaoGeral.input.safeParse({ propriedade }).success, false, propriedade)
})

test('a row carries the day as a date and each metric as a number, under its own name', () => {
  const row = {
    dimensionValues: [{ value: '20261201' }, { value: '/a' }],
    metricValues: [{ value: '7' }, { value: '3' }],
  }
  const answered = paginas.answer({ status: 200, body: { rows: [row], rowCount: 1 } })
  assert.deepEqual(answered.kind === 'OK' && answered.value, {
    linhas: [{ data: '2026-12-01', pagina: '/a', visualizacoes: 7, usuarios: 3 }],
    temMais: false,
    total: 1,
  })
  const none = paginas.answer({ status: 200, body: {} })
  assert.deepEqual(none.kind === 'OK' && none.value.linhas, [])
  const word = { ...row, metricValues: [{ value: 'muitas' }, { value: '3' }] }
  assert.equal(paginas.answer({ status: 200, body: { rows: [word] } }).kind, 'UNREADABLE')
})

test('each property offers three tables, declared again from id and label alone', async () => {
  const declared = (await accountReach()).connector.tables?.declared ?? []
  assert.deepEqual(
    declared.map(sourceOf),
    ['1234', '5678', '9012'].flatMap((id) =>
      ['visao_geral', 'canais', 'paginas'].map((report) => `${report}_${id}`),
    ),
  )
  assert.equal(declared[0]?.label['pt-BR'], 'Site da padaria: Visão geral')
  for (const table of declared) {
    const again = copiedDeclarationOf(googleAnalytics, sourceOf(table), table.label['pt-BR'])
    assert.deepEqual(again?.columns, table.columns)
    assert.deepEqual(again?.key, table.key)
  }
})

test('every column of a table is in the rows the copy reads', async () => {
  const reach = await accountReach()
  for (const [title, first] of [
    ['Visão geral', { data: '2026-12-01', sessoes: '120', usuarios_novos: '40' }],
    ['Canais', { canal: 'Organic Search', eventos_principais: '2' }],
    ['Páginas', { pagina: '/', visualizacoes: '180', usuarios: '80' }],
  ] as const) {
    const [row] = await copied(reach, `Site da padaria: ${title}`)
    assert.partialDeepStrictEqual(row, first, title)
    assert.ok(
      Object.values(row ?? {}).every((cell) => cell !== null),
      title,
    )
  }
})

test('a report longer than a page is read whole, and one that fills it exactly ends', async () => {
  for (const count of [2500, 1000, 1001]) {
    const fake = googleAnalyticsFake()
    fake.switches.rows = count
    const rows = await copied(await accountReach(fake), 'Site da padaria: Páginas')
    assert.equal(rows.length, count)
    assert.equal(new Set(rows.map(({ pagina }) => pagina)).size, count)
  }
})

test('a property the person lost leaves the others', async () => {
  const fake = googleAnalyticsFake()
  const reach = await tableReachOf(googleAnalytics, fake)
  const whole = await withAccountTables(reach)
  assert.ok(!('kind' in whole))
  const marked = whole.found?.map(({ id, place }) => ({ source: id, place }))
  fake.switches.gone.add('properties/1234')
  const left = await withAccountTables(reach, marked)
  assert.ok(!('kind' in left), JSON.stringify(left))
  assert.deepEqual([...new Set(left.found?.map(({ place }) => place))], ['5678', '9012'])
})
