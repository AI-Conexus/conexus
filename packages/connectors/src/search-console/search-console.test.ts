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
import { searchConsole } from './definition.ts'
import type { SearchConsoleFake } from './fake.ts'
import { searchConsoleFake } from './fake.ts'
import { consultas, desempenho, pageOf, paginas } from './operations/relatorios.ts'
import { SiteList, sites } from './operations/sites.ts'

runConformance(searchConsole, searchConsoleFake())

const SITE = 'https://www.exemplo.test/'

async function accountReach(fake = searchConsoleFake()) {
  const found = await withAccountTables(await tableReachOf(searchConsole, fake))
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

test('the login asks the read scope of Search Console alone, and no copy takes it yet', () => {
  assert.equal(searchConsole.auth.kind, 'oauth2_code')
  if (searchConsole.auth.kind !== 'oauth2_code') return
  const url = authorizeUrl(searchConsole.auth, {
    clientId: 'c',
    redirectUri: 'https://hub.exemplo.test/integrations/return',
    state: 's',
    challenge: 'x',
  })
  assert.equal(
    url.searchParams.get('scope'),
    'openid email https://www.googleapis.com/auth/webmasters.readonly',
  )
  assert.equal(searchConsole.auth.credentialClass, 'EXCLUSIVE')
})

test('the sites read says each site and its permission', () => {
  const answered = sites.answer({
    status: 200,
    body: { siteEntry: [{ siteUrl: SITE, permissionLevel: 'siteOwner' }] },
  })
  assert.deepEqual(answered.kind === 'OK' && answered.value.linhas, [
    { site: SITE, permissao: 'siteOwner' },
  ])
  const none = sites.answer({ status: 200, body: {} })
  assert.deepEqual(none.kind === 'OK' && none.value.linhas, [])
})

test('a report asks final web data of the last days in Pacific time, one row past the page', () => {
  // 03:00 UTC of the 10th is still the 9th in California.
  const at = new Date('2026-03-10T03:00:00Z')
  const asked = requestOf(consultas, { site: SITE }, { ref: null }, at)
  assert.equal(
    asked.path,
    '/webmasters/v3/sites/https%3A%2F%2Fwww.exemplo.test%2F/searchAnalytics/query',
  )
  assert.deepEqual(asked.body, {
    startDate: '2025-12-10',
    endDate: '2026-03-09',
    dimensions: ['date', 'query'],
    type: 'web',
    scope: 'overall',
    aggregationType: 'auto',
    dataState: 'final',
    rowLimit: 1001,
    startRow: 0,
  })
  const whole = requestOf(desempenho, { site: SITE }, { ref: null }, at)
  assert.partialDeepStrictEqual(whole.body, { startDate: '2024-11-15', dimensions: ['date'] })
  const chosen = { site: SITE, inicio: '2026-01-01', fim: '2026-01-31', offset: 1000 }
  assert.partialDeepStrictEqual(requestOf(paginas, chosen, { ref: null }, at).body, {
    startDate: '2026-01-01',
    endDate: '2026-01-31',
    startRow: 1000,
  })
})

test('a site that would leave its path is refused before anything is asked', () => {
  for (const site of ['https://a.test/../x', 'https://a.test/?q=1', 'ftp://a.test/', 'a b'])
    assert.equal(consultas.input.safeParse({ site }).success, false, site)
})

test('a small click rate reaches the copy as a number the lake reads', () => {
  const row = {
    keys: ['2026-12-01'],
    clicks: 1,
    impressions: 3_000_000,
    ctr: 1 / 3_000_000,
    position: 1 / 3,
  }
  const answered = desempenho.answer({ status: 200, body: { rows: [row] } })
  assert.deepEqual(answered.kind === 'OK' && answered.value.linhas, [
    { data: '2026-12-01', cliques: 1, impressoes: 3_000_000, ctr: 0, posicao: 0.333333 },
  ])
})

test('each verified site offers three tables, declared again from id and label alone', async () => {
  const reach = await accountReach()
  const declared = reach.connector.tables?.declared ?? []
  assert.deepEqual(
    declared.map(({ label }) => label['pt-BR']),
    ['https://www.exemplo.test/', 'sc-domain:loja.exemplo.test'].flatMap((site) =>
      ['Desempenho', 'Buscas', 'Páginas'].map((report) => `${site}: ${report}`),
    ),
  )
  assert.equal(new Set(declared.map(sourceOf)).size, 6)
  for (const table of declared) {
    const again = copiedDeclarationOf(searchConsole, sourceOf(table), table.label['pt-BR'])
    assert.deepEqual(again?.columns, table.columns)
    assert.deepEqual(again?.key, table.key)
    assert.equal(
      again?.source.kind === 'OPERATION' && again.source.operation,
      table.source.kind === 'OPERATION' && table.source.operation,
    )
  }
})

test('the pages table keeps no query string, and two addresses that differ only there stay two rows', async () => {
  const rows = await copied(await accountReach(), `${SITE}: Páginas`)
  assert.deepEqual(
    rows.map(({ pagina }) => pagina),
    [
      'https://www.exemplo.test/produtos/',
      'https://www.exemplo.test/pedido',
      'https://www.exemplo.test/pedido',
    ],
  )
  assert.equal(new Set(rows.map(({ variante }) => variante)).size, 3)
  assert.ok(!JSON.stringify(rows).includes('exemplo.test%'), 'no query string value is copied')
  assert.equal(pageOf('https://a.test/x#ana').pagina, 'https://a.test/x')
})

test('a report longer than a page is read whole, and one that fills it exactly ends', async () => {
  for (const count of [2500, 1000, 1001]) {
    const fake = searchConsoleFake()
    fake.switches.rows = count
    const rows = await copied(await accountReach(fake), `${SITE}: Buscas`)
    assert.equal(rows.length, count)
    assert.equal(new Set(rows.map(({ consulta }) => consulta)).size, count)
  }
})

test('a site the person lost leaves the others', async () => {
  const fake = searchConsoleFake()
  const reach = await tableReachOf(searchConsole, fake)
  const whole = await withAccountTables(reach)
  assert.ok(!('kind' in whole))
  const marked = whole.found?.map(({ id, place }) => ({ source: id, place }))
  fake.switches.gone.add(SITE)
  const left = await withAccountTables(reach, marked)
  assert.ok(!('kind' in left), JSON.stringify(left))
  assert.deepEqual(
    [...new Set(left.found?.map(({ place }) => place))],
    ['sc-domain:loja.exemplo.test'],
  )
})

test('a site whose address the kit refuses offers no table, and the others keep theirs', async () => {
  const fake = withRefusedSites(searchConsoleFake())
  const declared = (await accountReach(fake)).connector.tables?.declared ?? []
  assert.equal(declared.length, 6)
  assert.ok(declared.every(({ label }) => !label['pt-BR'].includes('recusado')))
})

/** The double with two sites more, whose addresses no request can carry. */
function withRefusedSites(fake: SearchConsoleFake): SearchConsoleFake {
  return {
    ...fake,
    async handle(request) {
      const answered = await fake.handle(request)
      if (new URL(request.url).pathname !== '/webmasters/v3/sites') return answered
      const { siteEntry } = SiteList.parse(await answered.json())
      const more = ['https://recusado.exemplo.test/@loja/', 'https://recusado.exemplo.test/a..b/']
      return Response.json({
        siteEntry: [
          ...siteEntry,
          ...more.map((siteUrl) => ({ siteUrl, permissionLevel: 'siteOwner' })),
        ],
      })
    },
  }
}
