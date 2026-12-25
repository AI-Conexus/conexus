import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  getLakeTablesOfConnection,
  getMovedLakeTable,
  getTreatmentModel,
  listMembers,
  listModelAccounts,
  listTreatedTables,
  TreatedTables,
  TreatmentModel,
} from '@conexus/hub-api'
import type { Locator, Page } from 'playwright-core'
import type { Replies } from './layout-harness.ts'
import { createHarness, DESKTOP, failure, ok, PHONE } from './layout-harness.ts'
import { pointAndClick } from './layout-pointer.ts'
import { atBottomEdge, reach } from './refusal-kit.ts'
import { fromMenu, longAccounts } from './refusal-model-accounts.ts'
import { copiedLake } from './src/hub/connectors/utils/test-lake-fixtures.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { OWNER } from './sweep-replies.ts'
import { DONE, SHOP, sourceReplies } from './sweep-source-fixtures.ts'
import { MODEL_ID, TABLES, withTreatments } from './sweep-treatment-states.ts'

// Someone else takes away what a person is editing (card #2426): the screen says it changed, where
// the person was, instead of dropping what they did.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const API = `/api/companies/${COMPANY.id}`
const TREATED = `${API}/data/treated`
const STALE = 'Isto mudou depois que você abriu. Sua alteração não foi salva.'
const SQL = 'select nunota from bronze.sankhya__notas'
const MODEL_ACCOUNTS = `/${COMPANY.nickname}/settings/model-accounts`
const LISTED = `GET ${API}/model-accounts`

/** The list the Hub reads once someone removed the last account of the queue. */
function withoutTheLast(replies: Replies): Replies {
  const read = listModelAccounts.success.body.parse(replies[LISTED]?.json)
  return { [LISTED]: ok(listModelAccounts, { ...read, company: read.company.slice(0, -1) }) }
}

/** The last account of the queue, which the other person removes. */
function lastAccount() {
  const read = listModelAccounts.success.body.parse(longAccounts()[LISTED]?.json)
  const account = read.company.at(-1)
  assert.ok(account !== undefined)
  return account
}
const REMOVED = lastAccount()

/** The treatment of the page, under the name the Hub answers it with. */
function treatment(name: string): Replies {
  const version = {
    number: 1,
    sql: SQL,
    inputs: [{ layer: 'bronze' as const, table: 'sankhya__notas' }],
    hash: '1'.repeat(64),
    tests: [],
    proposedBy: 'Ana Lima',
    proposedAt: '2026-11-25T17:00:00.000Z',
    approvedBy: 'Ana Lima',
    approvedAt: '2026-11-25T17:30:00.000Z',
  }
  const model = {
    id: MODEL_ID,
    name,
    description: 'O que conta como venda',
    active: version,
    proposal: null,
  }
  const tables = TABLES.tables.map((one) => (one.layer === 'gold' ? { ...one, ...model } : one))
  return {
    [`GET ${TREATED}/models/${MODEL_ID}`]: ok(
      getTreatmentModel,
      TreatmentModel.parse({ ...model, versions: [version] }),
    ),
    [`GET ${TREATED}`]: ok(listTreatedTables, TreatedTables.parse({ ...TABLES, tables })),
  }
}

/** One change a person was making, and what someone else did to its target meanwhile. */
type Taken = {
  title: string
  path: string
  replies: () => Replies
  refused: string
  /** What the Hub answers from the moment the other person acted. */
  after: (replies: Replies) => Replies
  /** Types or picks something, and hands back the control that saves it. */
  change: (page: Page) => Promise<Locator>
}

const TAKEN: Taken[] = [
  {
    title: 'todas as tabelas desmarcadas com o intervalo mudado',
    path: `/${COMPANY.nickname}/data/sources/${SHOP.slug}`,
    replies: () => ({
      ...withTreatments(),
      ...sourceReplies(DONE),
      [`GET ${API}/connections/${SHOP.id}/lake-tables`]: ok(
        getLakeTablesOfConnection,
        copiedLake(['TGFCAB']),
      ),
    }),
    refused: `PUT ${API}/connections/${SHOP.id}/lake-copy`,
    after: () => ({
      [`GET ${API}/connections/${SHOP.id}/lake-tables`]: ok(
        getLakeTablesOfConnection,
        copiedLake([]),
      ),
    }),
    async change(page) {
      await reach(page, page.getByRole('combobox', { name: 'Intervalo', exact: true }))
      await reach(page, page.getByRole('option', { name: '6 h', exact: true }))
      return atBottomEdge(page.getByRole('button', { name: 'Salvar', exact: true }))
    },
  },
  {
    title: 'a pessoa removida com acessos escolhidos',
    path: `/${COMPANY.nickname}/settings/access`,
    replies: () => ({ ...OWNER, ...withTreatments() }),
    refused: `PATCH ${API}/data-grants/lake`,
    after(replies) {
      const read = listMembers.success.body.parse(replies[`GET ${API}/members`]?.json)
      const members = read.members.filter((one) => one.personId !== 'person-long')
      return { [`GET ${API}/members`]: ok(listMembers, { members, next: read.next }) }
    },
    async change(page) {
      await reach(page, page.getByRole('combobox', { name: 'Grupo ou pessoa', exact: true }))
      await reach(page, page.getByRole('option', { name: 'Nome Completo Muito Comprido' }))
      await reach(page, page.getByRole('combobox', { name: 'Acesso à camada Bronze' }))
      await reach(page, page.getByRole('option', { name: 'A camada inteira', exact: true }))
      return atBottomEdge(page.getByRole('button', { name: 'Salvar o acesso aos dados' }))
    },
  },
  {
    title: 'a tabela movida com SQL digitado',
    path: `/${COMPANY.nickname}/data/treatments/venda`,
    replies: () => ({ ...withTreatments(), ...treatment('venda') }),
    refused: `POST ${TREATED}/models/${MODEL_ID}/versions`,
    after: () => ({
      ...treatment('faturamento__venda'),
      [`GET ${API}/lake-layers/gold/tables/venda/moved-to`]: ok(getMovedLakeTable, {
        name: 'faturamento__venda',
      }),
    }),
    async change(page) {
      await reach(page, page.getByRole('button', { name: 'Propor mudança' }))
      const form = page.getByRole('dialog', { name: 'Propor mudança' })
      await form.getByRole('textbox', { name: 'SQL' }).fill(`${SQL}\nwhere nunota > 0`)
      return atBottomEdge(form.getByRole('button', { name: 'Salvar' }))
    },
  },
  {
    title: 'a conta removida com o nome digitado',
    path: MODEL_ACCOUNTS,
    replies: longAccounts,
    refused: `PATCH ${API}/model-accounts/${REMOVED.id}`,
    after: withoutTheLast,
    async change(page) {
      await fromMenu(page, REMOVED.label, 'Renomear')
      await page.getByRole('textbox', { name: /Novo nome/ }).fill('Outro nome')
      return atBottomEdge(page.getByRole('button', { name: 'Salvar nome' }))
    },
  },
  {
    title: 'a conta removida com pessoas marcadas',
    path: MODEL_ACCOUNTS,
    replies: longAccounts,
    refused: `PUT ${API}/model-accounts/${REMOVED.id}/assignees`,
    after: withoutTheLast,
    async change(page) {
      await fromMenu(page, REMOVED.label, 'Dar a pessoas…')
      const dialog = page.getByRole('alertdialog')
      await reach(page, dialog.getByRole('checkbox').first())
      return dialog.getByRole('button', { name: 'Salvar', exact: true })
    },
  },
]

/** Every point of its height, at its middle, is the element itself: nothing clips or covers it. */
async function assertInView(one: Locator, said: string) {
  const hidden = await one.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect()
    return [y + 2, y + height / 2, y + height - 2].filter((at) => {
      const hit = document.elementFromPoint(x + width / 2, at)
      return hit === null || !element.contains(hit)
    })
  })
  assert.deepEqual(hidden, [], `${said} não está à vista`)
}

// slow: each case opens the built screens in a real browser; jsdom has no pointer and no layout.
for (const viewport of [DESKTOP, PHONE]) {
  for (const taken of TAKEN) {
    const { title, path, replies, refused, change } = taken
    test(`${title}: o aviso fica à vista, em ${viewport.width}px`, async () => {
      const served: Replies = { ...replies(), [refused]: failure('WRITE_STALE') }
      const page = await harness.open(path, { viewport, replies: served })
      const save = await change(page)
      // The other person acts; the refused save reads the screen again.
      Object.assign(served, taken.after(served))
      await pointAndClick(page, save)
      const notice = page.getByRole('alert')
      assert.equal(await notice.textContent({ timeout: 10_000 }), STALE)
      // The last notice to stand is the one the person presses: saving is no longer offered.
      await save.and(page.locator(':enabled')).waitFor({ state: 'hidden' })
      await assertInView(notice, 'o aviso')
      const see = page.getByRole('button', { name: 'Ver como está agora' })
      await assertInView(see, 'o botão')
      await pointAndClick(page, see)
      await notice.waitFor({ state: 'detached' })
      await page.close()
    })
  }
}
