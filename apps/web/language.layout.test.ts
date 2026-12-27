import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  getCompany,
  getLakeTablesOfConnection,
  LAKE_LAYERS,
  LakeTableSummary,
  ListedFolder,
  listDataGrants,
  listLakeFolders,
  listLakeTableRuns,
  listLakeTables,
  listTreatedTables,
  readCompanyData,
} from '@conexus/contracts'
import type { Replies } from './layout-harness.ts'
import { createHarness, DESKTOP, ok, sessionReply } from './layout-harness.ts'
import { copiedLake } from './src/features/connectors/utils/test-lake-fixtures.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { mayOf } from './src/platform/test-may.ts'
import { connectionOf, connectionPage, connectionsPage } from './sweep-connections.ts'
import { central, OWNER, projectsPage, SIGNED_IN } from './sweep-replies.ts'
import { TREATMENT_STATES } from './sweep-treatment-states.ts'

// The built screens in a real browser, in the language the browser asks for.
const SIGNED_OUT: Replies = {
  'GET /api/auth/get-session': sessionReply(undefined),
}

const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

for (const { locale, lang, ended, missing, back } of [
  {
    locale: 'pt-BR',
    lang: 'pt-BR',
    ended: 'Sua sessão terminou. Entre de novo para continuar.',
    missing: 'Não encontramos o que você procurou.',
    back: 'Voltar ao início',
  },
  {
    locale: 'en-US',
    lang: 'en',
    ended: 'Your session ended. Sign in again to continue.',
    missing: "We didn't find what you were looking for.",
    back: 'Back to home',
  },
]) {
  test(`com o navegador em ${locale}, a entrada e a página que não existe falam ${lang}`, async () => {
    const page = await harness.open('/login?reason=session-ended', {
      viewport: DESKTOP,
      replies: SIGNED_OUT,
      locale,
    })
    await page.getByText(ended).waitFor()
    assert.equal(await page.locator('html').getAttribute('lang'), lang)
    await page.close()

    // Signed in: signed out, a word that may be a company's nickname asks to sign in first (#2136).
    const lost = await harness.open('/nada-aqui', {
      viewport: DESKTOP,
      replies: SIGNED_IN,
      locale,
    })
    await lost.getByRole('heading', { name: missing }).waitFor()
    await lost.getByRole('link', { name: back }).waitFor()
    await lost.close()
  })
}

// The company before its owner chooses the nickname, so its pages lead to step 1 of the first entry.
const FIRST_ENTRY: Replies = {
  ...OWNER,
  [`GET /api/companies/${COMPANY.id}`]: ok(getCompany, {
    company: { ...COMPANY, nickname: null },
    role: 'owner',
    mayInviteAs: ['owner'],
    may: mayOf('owner'),
  }),
}

for (const { area, path, replies, heading, button } of [
  {
    area: 'a entrada',
    path: '/login',
    replies: SIGNED_OUT,
    heading: 'Sign in to Conexus',
    button: 'Sign in',
  },
  {
    area: 'as Configurações',
    path: `/${COMPANY.nickname}/settings/people`,
    replies: OWNER,
    heading: 'People and invitations',
    button: 'Send invitation',
  },
  {
    area: 'a primeira entrada',
    path: `/welcome/${COMPANY.id}/company`,
    replies: FIRST_ENTRY,
    heading: 'Your company',
    button: 'Save and continue',
  },
  {
    area: 'a Central',
    path: '/operations/clients/new',
    replies: central('NONE'),
    heading: 'Register client',
    button: 'Register client',
  },
  {
    area: 'os Projetos',
    path: `/${COMPANY.nickname}/projects`,
    replies: { ...OWNER, ...projectsPage(COMPANY.id, { empty: true }) },
    heading: 'All projects',
    button: 'New project',
  },
]) {
  test(`em inglês, ${area}: o título e o botão`, async () => {
    const page = await harness.open(path, { viewport: DESKTOP, replies, locale: 'en-US' })
    await page.getByRole('heading', { name: heading }).first().waitFor()
    await page.getByRole('button', { name: button }).first().waitFor()
    await page.close()
  })
}

// A connection whose kit says its names in both languages: what the screen reads is the English one.
const LINKED = connectionOf({ name: 'Matriz' })
const LINKED_HUB: Replies = {
  ...OWNER,
  ...connectionsPage(COMPANY.id, true, [LINKED]),
  ...connectionPage(COMPANY.id, LINKED),
  [`GET /api/companies/${COMPANY.id}/connections/${LINKED.id}/lake-tables`]: ok(
    getLakeTablesOfConnection,
    copiedLake(['TGFCAB']),
  ),
}

test('em inglês, Conectores: o título, o botão e o nome que o conector declara', async () => {
  const page = await harness.open(`/${COMPANY.nickname}/data/sources?view=connectors`, {
    viewport: DESKTOP,
    replies: LINKED_HUB,
    locale: 'en-US',
  })
  await page.getByRole('heading', { name: 'Sources' }).waitFor()
  await page.getByRole('link', { name: 'Open Sankhya' }).waitFor()
  await page.getByText('Business system').first().waitFor()
  await page.close()
})

test('em inglês, uma ligação: o título, o botão e o nome de uma tabela que ela lê', async () => {
  const page = await harness.open(`/${COMPANY.nickname}/data/sources/${LINKED.id}`, {
    viewport: DESKTOP,
    replies: LINKED_HUB,
    locale: 'en-US',
  })
  await page.getByRole('button', { name: 'Test', exact: true }).waitFor()
  await page.getByRole('tab', { name: 'Access' }).click()
  await page.getByRole('heading', { name: 'The connection' }).waitFor()
  await page.getByRole('tab', { name: /^Tables/ }).click()
  await page.getByText('Invoices and orders').first().waitFor()
  await page.close()
})

test('em inglês, Acessos: o título, o botão e o nome de uma ferramenta do conector', async () => {
  const page = await harness.open(`/${COMPANY.nickname}/settings/access`, {
    viewport: DESKTOP,
    replies: {
      ...LINKED_HUB,
      [`GET /api/companies/${COMPANY.id}/data-grants`]: ok(listDataGrants, {
        targets: [
          {
            to: { kind: 'COMPANY' },
            connections: [
              { connectionId: LINKED.id, access: { kind: 'TOOLS', operations: ['pedidos'] } },
            ],
            lake: { bronze: { kind: 'NONE' }, silver: { kind: 'NONE' }, gold: { kind: 'NONE' } },
          },
        ],
        apps: [],
      }),
      [`GET /api/companies/${COMPANY.id}/lake-tables`]: ok(listLakeTables, []),
      [`GET /api/companies/${COMPANY.id}/data/treated`]: ok(listTreatedTables, {
        lake: 'CURRENT',
        lastRun: null,
        tables: [],
      }),
      ...Object.fromEntries(
        LAKE_LAYERS.map((layer) => [
          `GET /api/companies/${COMPANY.id}/lake-layers/${layer}/folders`,
          ok(listLakeFolders, []),
        ]),
      ),
    },
    locale: 'en-US',
  })
  await page.getByRole('heading', { name: 'Access' }).first().waitFor()
  await page.getByRole('combobox', { name: 'Group or person' }).click()
  await page.getByRole('option', { name: 'Whole company' }).click()
  await page.getByRole('button', { name: 'Save the access to Matriz' }).waitFor()
  await page.getByRole('checkbox', { name: 'Orders' }).waitFor()
  await page.close()
})

// A copied table whose kit says its label in both languages.
const COPIED = LakeTableSummary.parse({
  id: '11111111-1111-4111-8111-111111111111',
  connection: { id: LINKED.id, name: 'Matriz', connector: 'sankhya' },
  name: 'sankhya__notas',
  label: { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' },
  description: { 'pt-BR': 'Cabeçalho das notas e pedidos', en: 'Invoice and order headers' },
  source: 'TGFCAB',
  mode: { kind: 'CHANGED', column: 'DTALTER', registry: false },
  interval: '24h',
  startDate: null,
  rows: 118_402,
  bytes: 6_100_000,
  created: { at: '2026-11-02T13:00:00.000Z', by: { name: 'Marina' } },
  columns: [],
  lastRun: null,
  next: null,
  missing: null,
})

const DATA_HUB: Replies = {
  ...LINKED_HUB,
  ...projectsPage(COMPANY.id),
  [`GET /api/companies/${COMPANY.id}/lake-tables`]: ok(listLakeTables, [COPIED]),
  [`GET /api/companies/${COMPANY.id}/lake-layers/bronze/folders`]: ok(listLakeFolders, [
    ListedFolder.parse({ path: 'sankhya', tables: [COPIED.name] }),
  ]),
  [`GET /api/companies/${COMPANY.id}/lake-tables/${COPIED.id}/runs`]: ok(listLakeTableRuns, []),
  [`POST /api/companies/${COMPANY.id}/data/read`]: ok(readCompanyData, {
    kind: 'ROWS',
    columns: [{ name: 'NUNOTA', type: 'inteiro' }],
    rows: [['1']],
    more: false,
    copiedAt: null,
  }),
  [`GET /api/companies/${COMPANY.id}/data/treated`]: ok(listTreatedTables, {
    lake: 'CURRENT',
    lastRun: null,
    tables: [],
  }),
}

test('em inglês, Dados: o título, uma tabela e o grupo dela', async () => {
  const page = await harness.open(`/${COMPANY.nickname}/data/catalog?layer=bronze`, {
    viewport: DESKTOP,
    replies: DATA_HUB,
    locale: 'en-US',
  })
  await page.getByRole('heading', { name: 'Bronze', exact: true }).first().waitFor()
  await page.getByRole('main').getByRole('link', { name: 'Sankhya' }).click()
  await page.getByText('Invoices and orders').first().waitFor()
  await page.close()
})

test('em inglês, uma tabela copiada: o título, o grupo e a aba das rodadas', async () => {
  const page = await harness.open(`/${COMPANY.nickname}/data/bronze/${COPIED.name}`, {
    viewport: DESKTOP,
    replies: DATA_HUB,
    locale: 'en-US',
  })
  await page.getByRole('heading', { name: `bronze.${COPIED.name}` }).waitFor()
  await page.getByText('Invoice and order headers', { exact: true }).waitFor()
  await page.getByRole('tab', { name: 'Runs' }).waitFor()
  await page.close()
})

test('em inglês, uma tabela tratada: o título e o nome de uma coluna dela', async () => {
  const state = TREATMENT_STATES.find((one) => one.name === 'Dados, a tabela tratada')
  assert.ok(state, 'no sweep state of a treated table')
  const page = await harness.open(state.path, {
    viewport: DESKTOP,
    replies: state.replies,
    locale: 'en-US',
  })
  await page.getByRole('heading', { name: 'silver.sankhya__notas' }).waitFor()
  await page.getByRole('tab', { name: 'Columns' }).click()
  await page
    .getByRole('table', { name: 'Table columns' })
    .getByText('Invoice key', { exact: true })
    .waitFor()
  await page.close()
})
