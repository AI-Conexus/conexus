import assert from 'node:assert/strict'
import test from 'node:test'
import type { TableReach } from '@conexus/connector-sdk'
import {
  authorizeUrl,
  discoverTables,
  Rows,
  requestOf,
  sourceOf,
  toRequest,
  withAccountTables,
} from '@conexus/connector-sdk'
import { runConformance, signIn, tableReachOf, walkTable } from '@conexus/connector-sdk/testing'
import { z } from 'zod'
import { googleDrive } from './definition.ts'
import type { GoogleDriveFake } from './fake.ts'
import { googleDriveFake } from './fake.ts'
import { abas } from './operations/abas.ts'
import { linhas } from './operations/linhas.ts'
import { planilhas } from './operations/planilhas.ts'
import { recording } from './recordings.ts'

runConformance(googleDrive, googleDriveFake())

const PRECOS = '1PrecosInventados_planilha-000000000000001'
const CLIENTES = '1ClientesInventados_planilha-00000000000002'

async function accountReach(fake = googleDriveFake()) {
  const reach = await tableReachOf(googleDrive, fake)
  const found = await withAccountTables(reach)
  assert.ok(!('kind' in found), JSON.stringify(found))
  return found
}

/** Every table of the account with its rows, by the table's label. */
async function copied(reach: TableReach) {
  const tables = await discoverTables(reach)
  const rows = new Map<string, unknown>()
  for (const { declaration, columns } of tables) {
    assert.ok(columns, declaration.name)
    rows.set(
      declaration.label['pt-BR'],
      await walkTable(reach, declaration, { kind: 'ALL' }, columns),
    )
  }
  return rows
}

test('the login opens the file picker on spreadsheets and asks drive.file alone', () => {
  assert.equal(googleDrive.auth.kind, 'oauth2_code')
  if (googleDrive.auth.kind !== 'oauth2_code') return
  const url = authorizeUrl(googleDrive.auth, {
    clientId: 'c',
    redirectUri: 'https://hub.exemplo.test/integrations/return',
    state: 's',
    challenge: 'x',
  })
  assert.equal(url.searchParams.get('scope'), 'https://www.googleapis.com/auth/drive.file')
  assert.equal(url.searchParams.get('trigger_onepick'), 'true')
  assert.equal(url.searchParams.get('allow_multiple'), 'true')
  assert.equal(url.searchParams.get('mimetypes'), 'application/vnd.google-apps.spreadsheet')
  assert.equal(url.searchParams.get('prompt'), 'consent')
  assert.equal(url.searchParams.get('access_type'), 'offline')
  // No copy takes this grant until a measurement shows a renewal ends no earlier key (0077).
  assert.equal(googleDrive.auth.credentialClass, 'EXCLUSIVE')
  // The screens name the act and the empty state in the connector's words.
  assert.equal(googleDrive.auth.filePick?.choose['pt-BR'], 'Escolher planilhas')
})

test('the link is keyed by the person’s Drive id and named by their address', async () => {
  const fake = googleDriveFake()
  const signed = await signIn(googleDrive, fake)
  assert.ok(signed !== null && googleDrive.account.kind === 'reported')
  const { path, answer } = googleDrive.account.who
  const asked = toRequest(
    googleDrive,
    { method: 'GET', path, query: {}, body: undefined },
    signed.accessToken,
  )
  const who = await fake.handle(asked)
  assert.deepEqual(answer.parse(await who.json()), {
    ref: '10000000000000000001',
    label: 'ana@exemplo.test',
  })
})

test('a table is one tab with cells, of every picked spreadsheet, and its rows are standard text', async () => {
  const rows = await copied(await accountReach())
  assert.deepEqual(Object.fromEntries(rows), {
    'Preços inventados: Tabela': [
      { linha: '2', produto: 'Pão', preco_r: '12.5', vigencia: '2026-12-10', ativo: 'true' },
      { linha: '4', produto: 'Bolo', preco_r: '30', vigencia: '2026-12-10T14:11:00', ativo: null },
      { linha: '5', produto: 'Torta', preco_r: '#REF!', vigencia: '14:30:00', ativo: 'false' },
    ],
    'Clientes inventados: Clientes': [
      { linha: '2', nome_a1: 'Ana', nome_b1: 'ana', cidade: 'Lages' },
      { linha: '3', nome_a1: 'Bia', nome_b1: null, cidade: 'Lapa' },
    ],
    "Clientes inventados: Antigos d'ontem": [],
  })
})

const Titled = z.object({
  spreadsheetId: z.string(),
  properties: z.object({ title: z.string() }),
  sheets: z.array(z.object({ properties: z.looseObject({ title: z.string() }) })),
})

/** The double with every spreadsheet and every tab renamed in the answer that lists a spreadsheet's tabs. */
function renamed(fake: GoogleDriveFake): GoogleDriveFake {
  return {
    ...fake,
    async handle(request) {
      const answered = await fake.handle(request)
      const found = Titled.safeParse(
        await answered
          .clone()
          .json()
          .catch(() => null),
      )
      if (!found.success) return answered
      const { spreadsheetId, properties, sheets } = found.data
      return Response.json({
        spreadsheetId,
        properties: { title: `${properties.title} 2027` },
        sheets: sheets.map((sheet) => ({
          properties: { ...sheet.properties, title: `${sheet.properties.title} novo` },
        })),
      })
    },
  }
}

test('a table keeps its id when the spreadsheet and the tab are renamed, and no two tabs share one', async () => {
  const fake = googleDriveFake()
  const before = (await accountReach(fake)).connector.tables?.declared ?? []
  const after = (await accountReach(renamed(fake))).connector.tables?.declared ?? []
  const ids = before.map(sourceOf)
  assert.equal(new Set(ids).size, 3)
  assert.deepEqual(after.map(sourceOf), ids)
  assert.equal(after[0]?.label['pt-BR'], 'Preços inventados 2027: Tabela novo')
  const [first] = (await accountReach(fake)).found ?? []
  assert.deepEqual(first?.path, ['Preços inventados', 'Tabela'])
})

test('a spreadsheet the person took back leaves the others, and the API switched off takes none away', async () => {
  const fake = googleDriveFake()
  const reach = await tableReachOf(googleDrive, fake)
  const whole = await withAccountTables(reach)
  assert.ok(!('kind' in whole))
  const marked = whole.found?.map(({ id, place }) => ({ source: id, place }))

  fake.switches.gone.add(PRECOS)
  const left = await withAccountTables(reach, marked)
  assert.ok(!('kind' in left), JSON.stringify(left))
  assert.deepEqual(
    left.found?.map(({ place }) => place),
    [CLIENTES, CLIENTES],
  )

  fake.switches.apiOff = true
  const off = await withAccountTables(reach, marked)
  assert.ok('kind' in off)
  assert.notEqual(off.code, 'COPY_SOURCE_REFUSED')
})

test('a refusal that is the rate or a missing permission takes no spreadsheet as gone', async () => {
  function drive(reason: string) {
    return { error: { code: 403, message: 'No.', errors: [{ reason }] } }
  }
  function sheets(reason: string) {
    return { error: { code: 403, status: 'PERMISSION_DENIED', details: [{ reason }] } }
  }
  const cases = [
    [403, drive('userRateLimitExceeded'), 'COPY_SOURCE_UNREACHABLE', 60_000],
    [
      429,
      { error: { code: 429, status: 'RESOURCE_EXHAUSTED' } },
      'COPY_SOURCE_UNREACHABLE',
      60_000,
    ],
    [403, drive('insufficientPermissions'), 'COPY_SOURCE_NEEDS_REAUTH', null],
    [403, sheets('ACCESS_TOKEN_SCOPE_INSUFFICIENT'), 'COPY_SOURCE_NEEDS_REAUTH', null],
    // A limit Google names only in `details`, and the day's limit of the whole project.
    [403, sheets('RATE_LIMIT_EXCEEDED'), 'COPY_SOURCE_UNREACHABLE', 60_000],
    [403, drive('dailyLimitExceeded'), 'COPY_SOURCE_UNREACHABLE', 60_000],
  ] as const
  for (const [status, refused, code, waitMs] of cases) {
    const fake = googleDriveFake()
    const reach = await tableReachOf(googleDrive, {
      ...fake,
      handle: async (request) =>
        new URL(request.url).pathname === `/v4/spreadsheets/${PRECOS}`
          ? Response.json(refused, { status })
          : fake.handle(request),
    })
    const found = await withAccountTables(reach)
    assert.ok('kind' in found, code)
    assert.equal(found.code, code, JSON.stringify(refused))
    assert.equal(found.waitMs, waitMs, JSON.stringify(refused))
  }
})

test('a wait Google names is the one taken', () => {
  const answered = linhas.answer({ status: 429, body: {}, retryAfterMs: 5000 })
  assert.equal(answered.kind === 'BUSY' && answered.waitMs, 5000)
})

test('the Sheets API switched off is told apart by its own shape', () => {
  const details = [{ reason: 'SERVICE_DISABLED' }]
  const off = { error: { code: 403, status: 'PERMISSION_DENIED', details } }
  const answered = abas.answer({ status: 403, body: off })
  assert.equal(answered.kind, 'UNREADABLE')
})

/** One call of the rows read against the double, through the session, with the key its login gave. */
async function called(reach: TableReach, input: object) {
  const asked = requestOf(linhas, input, { ref: null }, new Date())
  const done = await reach.session.call(async (token) => {
    const sent = await reach.send(asked, { token, signal: reach.signal })
    return 'status' in sent ? linhas.answer(sent) : assert.fail('not sent')
  }, reach.signal)
  return done.kind === 'OK' && 'value' in done ? Rows.parse(done.value) : assert.fail(done.kind)
}

test('a tab is read page by page, each cursor giving the rows after the last', async () => {
  const reach = await tableReachOf(googleDrive, googleDriveFake())
  const tab = { planilha: PRECOS, aba: 'Tabela', limit: 2 }
  const seen: unknown[] = []
  let cursor: string | undefined
  do {
    const page = await called(reach, { ...tab, ...(cursor === undefined ? {} : { cursor }) })
    seen.push(page.linhas.map(({ linha }) => linha))
    assert.ok(seen.length <= 4, 'the cursor moves to the end of the grid')
    cursor = page.temMais === true ? page.seguinte : undefined
  } while (cursor !== undefined)
  // The grid has eight rows and the last three are empty: they are asked and bring nothing.
  assert.deepEqual(seen, [[2], [4, 5], [], []])
})

test('a header that says linha does not take the row column', () => {
  const header = [{ formattedValue: 'Linha' }]
  const row = [{ effectiveValue: { stringValue: 'A' } }]
  const data = [
    { rowData: [{ values: header }] },
    { startRow: 1, rowData: [{ values: row }], rowMetadata: [{}] },
  ]
  const properties = { gridProperties: { rowCount: 2 } }
  const body = { sheets: [{ properties, data }] }
  const answered = linhas.answer({ status: 200, body })
  assert.deepEqual(answered.kind === 'OK' && answered.value.linhas, [{ linha: 2, linha_a1: 'A' }])
})

test('a header with a gap counts the titled columns the copy leaves out', async () => {
  const account = googleDrive.tables?.account
  assert.ok(account)
  const header = ['a', '', 'c', 'd'].map((formattedValue) => ({ formattedValue }))
  const sheets = [
    { properties: { gridProperties: { rowCount: 9 } }, data: [{ rowData: [{ values: header }] }] },
  ]
  const answered = account.columns.answer({ status: 200, body: { sheets } })
  assert.ok(answered.kind === 'OK')
  assert.equal(answered.value.skipped, 2)
})

test('the list asks for spreadsheets out of the trash, those of shared drives too', () => {
  const { query } = requestOf(planilhas, {}, { ref: null }, new Date())
  assert.equal(query.q, "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false")
  assert.equal(query.supportsAllDrives, 'true')
  assert.equal(query.includeItemsFromAllDrives, 'true')
})

test('a list of spreadsheets of more than one page is read whole', async () => {
  const fake = googleDriveFake()
  fake.switches.pageFiles = 1
  const { found } = await accountReach(fake)
  assert.equal(found?.length, 3)
})

test('a file id that carries a path is refused before anything is asked', () => {
  for (const planilha of ['../../drive/v3/files', 'a/b?x=1', `${PRECOS}:getByDataFilter`]) {
    assert.equal(abas.input.safeParse({ planilha }).success, false, planilha)
    assert.equal(linhas.input.safeParse({ planilha, aba: 'Tabela' }).success, false, planilha)
  }
})

test('each read goes to its second page and names what the next one needs', () => {
  const [first] = [planilhas.answer({ status: 200, body: { nextPageToken: 'p', files: [] } })]
  assert.deepEqual(first, {
    kind: 'OK',
    value: { linhas: [], temMais: true, seguinte: 'p' },
  })
  const asked = requestOf(planilhas, { cursor: 'p', limit: 1 }, { ref: null }, new Date())
  assert.equal(asked.query.pageToken, 'p')

  const tabs = abas.answer({ status: 200, body: recording('abas-precos').body })
  assert.deepEqual(tabs.kind === 'OK' && tabs.value.linhas, [
    { planilha: PRECOS, id: 0, nome: 'Tabela', linhas: 8, colunas: 4 },
  ])

  const tab = { planilha: PRECOS, aba: "d'Ana", cursor: '4', limit: 2 }
  assert.deepEqual(requestOf(linhas, tab, { ref: null }, new Date()).body, {
    dataFilters: [{ a1Range: "'d''Ana'!1:1" }, { a1Range: "'d''Ana'!4:5" }],
  })
})
