import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  getLakeTablesOfConnection,
  LakeTableSummary,
  LakeTablesOfConnection,
  ListedFolder,
  listAppAccess,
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
import { OWNER, PROJECT_ID, projectsPage } from './sweep-replies.ts'
import { dayReplies } from './sweep-runs-states.ts'
import { DONE, SHOP, sourceReplies } from './sweep-source-fixtures.ts'
import { COPIED, withTreatments } from './sweep-treatment-states.ts'

// A save refused because someone else changed it first, on a screen longer than the window
// (card #2350): the sentence and its button must be in view where the person was when it appears,
// and the button never under the press that was refused, or a repeated press throws the choice away.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const API = `/api/companies/${COMPANY.id}`
const ACCESS = `/${COMPANY.nickname}/settings/access`
const STALE = 'Isto mudou depois que você abriu. Sua alteração não foi salva.'
const NONE = { kind: 'NONE' } as const
const NO_LAKE = { bronze: NONE, silver: NONE, gold: NONE }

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
    ...dayReplies([], 0),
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
      await pointAndClick(page, page.getByRole('tab', { name: /^Tabelas/ }))
      await choose(page, 'Intervalo', '6 h')
      return atBottomEdge(page.getByRole('button', { name: 'Salvar', exact: true }))
    },
  },
  {
    title: 'o diálogo Dar acesso com muitos grupos',
    path: `${ACCESS}?tab=resource&layer=silver`,
    replies: (): Replies => ({
      ...longAccess(),
      [`GET ${API}/data-grants`]: ok(listDataGrants, { targets: [], apps: [] }),
    }),
    refused: `PATCH ${API}/data-grants/lake`,
    async control(page: Page) {
      await reach(page, page.getByRole('button', { name: 'Dar acesso' }))
      const dialog = page.getByRole('dialog')
      await reach(page, dialog.getByRole('checkbox', { name: 'Grupo 30' }))
      return dialog.getByRole('button', { name: 'Dar acesso' })
    },
  },
  {
    title: 'o diálogo Mudar papel',
    path: `/${COMPANY.nickname}/settings/people`,
    replies: longAccess,
    refused: `PUT ${API}/members/person-long`,
    async control(page: Page) {
      await reach(
        page,
        page.getByRole('button', { name: 'Mudar papel: Nome Completo Muito Comprido' }),
      )
      const dialog = page.getByRole('alertdialog')
      await reach(page, dialog.getByRole('combobox'))
      await reach(page, page.getByRole('option', { name: 'Desenvolvedor' }))
      return dialog.getByRole('button', { name: 'Mudar papel', exact: true })
    },
  },
  {
    title: 'Dar acesso ao app, com o botão de largura toda clicado à esquerda',
    path: `/${COMPANY.nickname}/projects/${PROJECT_ID}/access`,
    at: 0.15,
    replies: (): Replies => ({
      ...OWNER,
      ...projectsPage(COMPANY.id),
      [`GET ${API}/projects/${PROJECT_ID}/access`]: ok(listAppAccess, {
        roles: [{ name: 'vendedor', label: 'Vendedor' }],
        published: true,
        mayAddMembers: [
          { personId: 'person-carla', name: 'Carla Souza', email: 'carla@example.test' },
        ],
        people: many(13, (at) => ({
          personId: `person-${at}`,
          name: `Pessoa ${at}`,
          email: `p${at}@example.test`,
          role: 'vendedor',
          everyRole: false,
          roleDeclared: true,
          grantedAt: '2026-10-28T12:00:00.000Z',
        })),
        invitations: [],
      }),
    }),
    refused: `PUT ${API}/projects/${PROJECT_ID}/access/person-carla`,
    async control(page: Page) {
      const person = page.getByRole('combobox', { name: 'Pessoa', exact: true })
      await reach(page, person)
      await reach(page, page.getByRole('option', { name: 'Carla Souza' }))
      const form = page.locator('form', { has: person })
      return atBottomEdge(form.getByRole('button', { name: 'Dar acesso' }))
    },
  },
]

type Box = { x: number; y: number; width: number; height: number }

async function boxOf(one: Locator): Promise<Box> {
  const box = await one.boundingBox()
  assert.ok(box !== null)
  return box
}

/** How far a point stands from a box: 0 inside it. */
function clearance(point: { x: number; y: number }, box: Box): number {
  return Math.hypot(
    Math.max(box.x - point.x, 0, point.x - box.x - box.width),
    Math.max(box.y - point.y, 0, point.y - box.y - box.height),
  )
}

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
  for (const { title, path, replies, refused, control, at = 0.5 } of WRITES) {
    test(`${title}: o aviso fica à vista, em ${viewport.width}px`, async () => {
      const page = await harness.open(path, {
        viewport,
        replies: { ...replies(), [refused]: failure('WRITE_STALE') },
      })
      const target = await control(page)
      await target.scrollIntoViewIfNeeded()
      const pressed = await boxOf(target)
      const press = { x: pressed.x + pressed.width * at, y: pressed.y + pressed.height / 2 }
      if (at === 0.5) await pointAndClick(page, target)
      else await target.click({ position: { x: pressed.width * at, y: pressed.height / 2 } })
      const notice = page.getByRole('alert')
      assert.equal(await notice.textContent({ timeout: 5_000 }), STALE)
      await assertInView(notice, 'o aviso', viewport)
      const see = page.getByRole('button', { name: 'Ver como está agora' })
      await assertInView(see, 'o botão', viewport)
      assert.ok(clearance(press, await boxOf(see)) >= 16, 'o botão nasceu onde foi o clique')
      await page.mouse.click(press.x, press.y)
      await notice.waitFor({ timeout: 2_000 })
      // The repeated press may land on a link, whose navigation scrolls the page back to its top
      // later than any scroll made here: the click brings the button into view as it is made.
      await see.click()
      await notice.waitFor({ state: 'detached' })
      await page.close()
    })
  }
  for (const { path, replies, refused, control } of WRITES.slice(0, 1)) {
    test(`com a releitura falha, a frase dela também fica à vista, em ${viewport.width}px`, async () => {
      const served: Replies = { ...replies(), [refused]: failure('WRITE_STALE') }
      const page = await harness.open(path, { viewport, replies: served })
      const target = await control(page)
      // Every read from here on fails, the one that follows the refused write among them.
      for (const key of Object.keys(served)) {
        if (key.startsWith('GET ')) served[key] = failure('DATABASE_UNAVAILABLE')
      }
      await pointAndClick(page, target)
      const see = page.getByRole('button', { name: 'Ver como está agora' })
      await pointAndClick(page, see)
      const unread = page.getByRole('alert').filter({ hasNotText: STALE })
      await unread.waitFor({ timeout: 10_000 })
      await assertInView(unread, 'a frase da leitura', viewport)
      await assertInView(see, 'o botão', viewport)
      await page.close()
    })
  }
}
