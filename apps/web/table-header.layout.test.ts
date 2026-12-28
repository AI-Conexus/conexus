import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  LakeTableSummary,
  listLakeTables,
  listTreatedTables,
  readCompanyData,
  TreatedTables,
} from '@conexus/contracts'
import type { Locator, Page } from 'playwright-core'
import type { Replies } from './layout-harness.ts'
import { createHarness, DESKTOP, ok, PHONE } from './layout-harness.ts'
import { COMPANY } from './src/lib/fixtures.ts'
import { MEMBER, projectsPage } from './sweep-replies.ts'
import { COPIED, NOTAS, TABLES, withTreatments } from './sweep-treatment-states.ts'

// Criterion 2 of #2444 with the worst headers a table has: the rows in sight do not depend on how
// long its description is, or on what it warns about.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const API = `/api/companies/${COMPANY.id}`
const PAGE = `/${COMPANY.nickname}/data`
const LONG =
  'Notas e pedidos do sistema de gestão, limpos e sem repetição: uma linha por nota, com os tipos de negócio, o parceiro, o vendedor, a condição de pagamento e a data em que a nota foi alterada pela última vez.'
const WARNED = {
  status: 'BUILT',
  rows: 128_402,
  at: NOTAS.lastRun.at,
  tests: [{ id: 'teste_2', outcome: 'FAIL', failures: 1 }],
} as const

const GRID = ok(readCompanyData, {
  kind: 'ROWS',
  columns: [{ name: 'nunota', type: 'inteiro' }],
  rows: Array.from({ length: 60 }, (_, row) => [`${1000 + row}`]),
  more: false,
  copiedAt: '2026-11-02T13:02:14.000Z',
})

/** The Prata and Ouro tables with their descriptions and last runs replaced. */
function treated(
  patch: { silver?: object; gold?: object },
  base: Replies = withTreatments(),
): Replies {
  const [silver, other, gold] = TABLES.tables
  return {
    ...base,
    [`GET ${API}/data/treated`]: ok(
      listTreatedTables,
      TreatedTables.parse({
        ...TABLES,
        tables: [{ ...silver, ...patch.silver }, other, { ...gold, ...patch.gold }],
      }),
    ),
    [`POST ${API}/data/read`]: GRID,
  }
}

const LONG_SILVER = { description: { 'pt-BR': LONG, en: LONG } }
const COPY_RUN = {
  id: '22222222-2222-4222-8222-222222222222',
  startedAt: '2026-11-02T13:00:00.000Z',
  endedAt: '2026-11-02T13:02:14.000Z',
  whole: false,
  attempt: 1,
  outcome: 'COMPLETE',
  read: 118_402,
  written: 118_402,
  machine: null,
}
const BRONZE: Replies = {
  ...withTreatments(),
  [`GET ${API}/lake-tables`]: ok(listLakeTables, [
    LakeTableSummary.parse({
      ...COPIED,
      description: { 'pt-BR': LONG, en: LONG },
      lastRun: COPY_RUN,
    }),
  ]),
  [`POST ${API}/data/read`]: GRID,
}

const SQL_LONG = 'sankhya__notas_e_pedidos_de_venda_por_parceiro_e_vendedor'

/** The Prata table under a long SQL name, with a long description and a warning. */
function longName(): Replies {
  const replies = treated({ silver: { ...LONG_SILVER, lastRun: WARNED, name: SQL_LONG } })
  return Object.fromEntries(
    Object.entries(replies).map(([key, reply]) => [
      key.replace('/sankhya__notas', `/${SQL_LONG}`),
      reply,
    ]),
  )
}

const CASES = [
  {
    name: 'Prata com nome SQL longo, descrição longa e aviso',
    path: `silver/${SQL_LONG}`,
    replies: longName(),
  },
  {
    name: 'Prata com descrição longa',
    path: 'silver/sankhya__notas',
    replies: treated({ silver: LONG_SILVER }),
  },
  {
    name: 'Prata com aviso',
    path: 'silver/sankhya__notas',
    replies: treated({ silver: { lastRun: WARNED } }),
  },
  {
    name: 'Prata com descrição longa e aviso',
    path: 'silver/sankhya__notas',
    replies: treated({ silver: { ...LONG_SILVER, lastRun: WARNED } }),
  },
  {
    name: 'Ouro travado, com proposta à espera e descrição longa',
    path: 'gold/venda',
    replies: treated({ gold: { description: LONG } }),
  },
  {
    name: 'Ouro com descrição longa e aviso',
    path: 'gold/venda',
    replies: treated({ gold: { description: LONG, proposal: null, lastRun: WARNED } }),
  },
  {
    name: 'Prata de um membro, com descrição longa e aviso',
    path: 'silver/sankhya__notas',
    replies: treated(
      { silver: { ...LONG_SILVER, lastRun: WARNED } },
      { ...withTreatments(), ...MEMBER, ...projectsPage(COMPANY.id) },
    ),
  },
  { name: 'Bronze com descrição longa', path: 'bronze/sankhya__notas', replies: BRONZE },
]

async function wholeRows(page: Page): Promise<number> {
  await page.locator('tbody tr').nth(23).waitFor()
  return page
    .locator('tbody tr')
    .evaluateAll(
      (rows) =>
        rows.filter((row) => row.getBoundingClientRect().bottom <= window.innerHeight).length,
    )
}

for (const { name, path, replies } of CASES) {
  test(`${name}: 24 linhas inteiras e as ações na linha do título em ${DESKTOP.width}px`, async () => {
    const page = await harness.open(`${PAGE}/${path}`, { viewport: DESKTOP, replies })
    const rows = await wholeRows(page)
    const title = await page.getByRole('heading', { level: 1 }).boundingBox()
    const actions = await page.locator('[data-slot=page-header-actions]').boundingBox()
    assert.ok(
      title && actions && actions.y < title.y + title.height,
      'the actions left the title line',
    )
    assert.ok(rows >= 24, `${rows} whole rows`)
    assert.deepEqual(page.problems, [])
    await page.close()
  })
}

async function lines(one: Locator): Promise<number> {
  return one.evaluate((element) =>
    Math.round(
      element.getBoundingClientRect().height /
        Number.parseFloat(getComputedStyle(element).lineHeight),
    ),
  )
}

for (const [viewport, way] of [
  [DESKTOP, 'mouse'],
  [DESKTOP, 'teclado'],
  [PHONE, 'toque'],
] as const) {
  test(`a descrição cortada ocupa uma linha e se lê inteira com ${way} em ${viewport.width}px`, async () => {
    const page = await harness.open(`${PAGE}/silver/sankhya__notas`, {
      viewport,
      replies: treated({ silver: LONG_SILVER }),
      hasTouch: way === 'toque',
    })
    const cut = page.getByRole('button', { name: LONG })
    await cut.waitFor()
    assert.equal(await lines(cut.locator('span')), 1)
    if (way === 'mouse') await cut.click()
    else if (way === 'toque') await cut.tap()
    else {
      await cut.focus()
      await page.keyboard.press('Enter')
    }
    const whole = page.getByRole('dialog')
    await whole.getByText(LONG).waitFor()
    assert.ok((await lines(whole.getByText(LONG))) > 1)
    await page.keyboard.press('Escape')
    await whole.waitFor({ state: 'detached' })
    assert.deepEqual(page.problems, [])
    await page.close()
  })
}

test(`o nome SQL longo fica em uma linha e se lê inteiro com o toque em ${DESKTOP.width}px`, async () => {
  const page = await harness.open(`${PAGE}/silver/${SQL_LONG}`, {
    viewport: DESKTOP,
    replies: longName(),
    hasTouch: true,
  })
  const cut = page.getByRole('button', { name: `silver.${SQL_LONG}`, exact: true })
  await cut.waitFor()
  const name = await cut.locator('span').evaluate((one) => ({
    height: one.getBoundingClientRect().height,
    letter: Number.parseFloat(getComputedStyle(one).fontSize),
  }))
  assert.ok(name.height < 2 * name.letter, `the name took ${name.height}px`)
  await cut.tap()
  await page.getByRole('dialog').getByText(`silver.${SQL_LONG}`).waitFor()
  assert.deepEqual(page.problems, [])
  await page.close()
})

test(`no toque, a frase cortada de cima abre a si mesma e não a vizinha em ${PHONE.width}px`, async () => {
  const page = await harness.open(`${PAGE}/silver/sankhya__notas`, {
    viewport: PHONE,
    replies: treated(
      { silver: LONG_SILVER },
      { ...withTreatments(), ...MEMBER, ...projectsPage(COMPANY.id) },
    ),
    hasTouch: true,
  })
  const first = page.getByRole('button', { name: LONG })
  await first.waitFor()
  const line = await first.locator('span').boundingBox()
  assert.ok(line)
  await page.touchscreen.tap(line.x + line.width / 2, line.y + line.height - 1)
  await page.getByRole('dialog').getByText(LONG).waitFor()
  assert.deepEqual(page.problems, [])
  await page.close()
})

test(`a proposta à espera não é espremida em ${DESKTOP.width}px`, async () => {
  const page = await harness.open(`${PAGE}/gold/venda`, {
    viewport: DESKTOP,
    replies: treated({ gold: { description: LONG } }),
  })
  const proposal = await page.getByRole('button', { name: /à espera/ }).boundingBox()
  assert.ok(proposal && proposal.width >= 192, `${proposal?.width}px`)
  await page.close()
})
