import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  getLakeTablesOfConnection,
  LakeTableSummary,
  LakeTablesOfConnection,
  ListedFolder,
  listConnections,
  listDataGrants,
  listLakeFolders,
  listLakeTables,
  listTeams,
  TeamId,
} from '@conexus/hub-api'
import type { Locator, Page } from 'playwright-core'
import type { Replies, Viewport } from './layout-harness.ts'
import { createHarness, DESKTOP, failure, ok, PHONE } from './layout-harness.ts'
import { pointAndClick } from './layout-pointer.ts'
import { SANKHYA } from './src/hub/connectors/utils/test-fixtures.ts'
import { copiedLake } from './src/hub/connectors/utils/test-lake-fixtures.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { connectionOf } from './sweep-connections.ts'
import { DONE, SHOP, sourceReplies } from './sweep-source-fixtures.ts'
import { COPIED, withTreatments } from './sweep-treatment-states.ts'

// A save refused because someone else changed it first, on a screen longer than the window
// (card #2350): the sentence and its button must be in view where the person was when it appears.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const API = `/api/companies/${COMPANY.id}`
const ACCESS = `/${COMPANY.nickname}/settings/access`
const STALE = 'Isto mudou depois que você abriu. Sua alteração não foi salva.'
const NO_LAKE = {
  bronze: { kind: 'NONE' },
  silver: { kind: 'NONE' },
  gold: { kind: 'NONE' },
} as const

function many<T>(count: number, of: (at: string) => T): T[] {
  return Array.from({ length: count }, (_, index) => of(String(index + 1).padStart(2, '0')))
}

/** Forty copied tables, thirty systems and thirty groups: every list is longer than the window. */
function longAccess(): Replies {
  const tables = many(40, (at) =>
    LakeTableSummary.parse({
      ...COPIED,
      id: `11111111-1111-4111-8111-1111111111${at}`,
      name: `sankhya__tabela_${at}`,
      label: { 'pt-BR': `Tabela ${at}`, en: `Table ${at}` },
    }),
  )
  return {
    ...withTreatments(),
    [`GET ${API}/connections`]: ok(listConnections, {
      connectors: [SANKHYA],
      connections: many(30, (at) => connectionOf({ name: `Sistema ${at}`, state: 'ACTIVE' })),
      mayManage: true,
    }),
    [`GET ${API}/lake-tables`]: ok(listLakeTables, tables),
    [`GET ${API}/lake-layers/bronze/folders`]: ok(listLakeFolders, [
      ListedFolder.parse({ path: 'sankhya', tables: tables.map((table) => table.name) }),
    ]),
    [`GET ${API}/lake-layers/gold/folders`]: ok(listLakeFolders, []),
    [`GET ${API}/teams`]: ok(listTeams, {
      teams: many(30, (at) => ({
        id: TeamId.parse(`team${at}`.padEnd(32, 'x')),
        name: `Grupo ${at}`,
        members: [],
      })),
    }),
    [`GET ${API}/data-grants`]: ok(listDataGrants, {
      targets: [
        {
          to: { kind: 'COMPANY' },
          connections: [],
          lake: { ...NO_LAKE, silver: { kind: 'LAYER' } },
        },
      ],
      apps: [],
    }),
  }
}

/** One source that copies thirty tables. */
function longCopy(): Replies {
  const [copied] = copiedLake(['TGFCAB']).tables
  assert.ok(copied?.copy.kind === 'MARKED')
  const { copy } = copied
  const tables = many(30, (at) =>
    LakeTablesOfConnection.shape.tables.element.parse({
      ...copied,
      source: `TGF${at}`,
      label: { 'pt-BR': `Tabela ${at}`, en: `Table ${at}` },
      copy: { ...copy, name: `sankhya__tabela_${at}` },
    }),
  )
  return {
    ...withTreatments(),
    ...sourceReplies(DONE),
    [`GET ${API}/connections/${SHOP.id}/lake-tables`]: ok(
      getLakeTablesOfConnection,
      copiedLake(['TGFCAB'], { tables }),
    ),
  }
}

async function reach(page: Page, control: Locator) {
  await control.scrollIntoViewIfNeeded()
  await pointAndClick(page, control)
}

async function choose(page: Page, label: string, option: string) {
  await reach(page, page.getByRole('combobox', { name: label, exact: true }))
  await reach(page, page.getByRole('option', { name: option, exact: true }))
}

async function forCompany(page: Page) {
  await choose(page, 'Grupo ou pessoa', 'Empresa toda')
}

/** The control at the bottom edge, as one who scrolled just far enough to reach it. */
async function atBottomEdge(control: Locator) {
  await control.waitFor()
  await control.evaluate((one) => one.scrollIntoView({ block: 'end' }))
  return control
}

const WRITES = [
  {
    title: 'o acesso aos dados com muitas tabelas',
    path: ACCESS,
    replies: longAccess,
    refused: `PATCH ${API}/data-grants/lake`,
    async control(page: Page) {
      await forCompany(page)
      await choose(page, 'Acesso à camada Bronze', 'Escolher tabelas')
      await reach(page, page.getByRole('checkbox', { name: 'Tabela 40' }))
      return atBottomEdge(page.getByRole('button', { name: 'Salvar o acesso aos dados' }))
    },
  },
  {
    title: 'o acesso a um sistema no meio de muitos',
    path: ACCESS,
    replies: longAccess,
    refused: `PUT ${API}/data-grants/connection`,
    async control(page: Page) {
      await forCompany(page)
      await choose(page, 'Acesso a Sistema 25', 'Lê')
      return atBottomEdge(page.getByRole('button', { name: 'Salvar o acesso a Sistema 25' }))
    },
  },
  {
    title: 'Tirar em "Quem lê" com muita gente embaixo',
    path: `${ACCESS}?tab=resource&layer=silver`,
    replies: longAccess,
    refused: `PATCH ${API}/data-grants/lake`,
    async control(page: Page) {
      const remove = page.getByRole('button', { name: 'Tirar o acesso de Empresa toda a Prata' })
      await remove.scrollIntoViewIfNeeded()
      return remove
    },
  },
  {
    title: 'o Salvar da cópia de um sistema',
    path: `/${COMPANY.nickname}/data/sources/${SHOP.slug}`,
    replies: longCopy,
    refused: `PUT ${API}/connections/${SHOP.id}/lake-copy`,
    async control(page: Page) {
      await choose(page, 'Intervalo', '6 h')
      return atBottomEdge(page.getByRole('button', { name: 'Salvar', exact: true }))
    },
  },
]

/** Every point of its height, at its middle, is the element itself: nothing clips or covers it. */
async function assertInView(one: Locator, said: string, viewport: Viewport) {
  const hidden = await one.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect()
    return [y + 2, y + height / 2, y + height - 2].filter((at) => {
      const hit = document.elementFromPoint(x + width / 2, at)
      return hit === null || !element.contains(hit)
    })
  })
  assert.deepEqual(hidden, [], `${said} não está à vista em ${viewport.width}px`)
}

// slow: each case opens the built screens in a real browser; jsdom has no pointer and no layout.
for (const viewport of [DESKTOP, PHONE]) {
  for (const { title, path, replies, refused, control } of WRITES) {
    test(`${title}: o aviso fica à vista, em ${viewport.width}px`, async () => {
      const page = await harness.open(path, {
        viewport,
        replies: { ...replies(), [refused]: failure('WRITE_STALE') },
      })
      await pointAndClick(page, await control(page))
      const notice = page.getByRole('alert')
      assert.equal(await notice.textContent({ timeout: 5_000 }), STALE)
      await assertInView(notice, 'o aviso', viewport)
      const see = page.getByRole('button', { name: 'Ver como está agora' })
      await assertInView(see, 'o botão', viewport)
      await pointAndClick(page, see)
      await notice.waitFor({ state: 'detached' })
      await page.close()
    })
  }
}
