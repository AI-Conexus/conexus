// The refused writes of the model accounts, for refusal-view.layout.test.ts.
import assert from 'node:assert/strict'
import { listModelAccounts, ModelAccount, ModelId } from '@conexus/contracts'
import type { Page } from 'playwright-core'
import type { Replies } from './layout-harness.ts'
import { ok } from './layout-harness.ts'
import type { Write } from './refusal-kit.ts'
import { atBottomEdge, many, reach } from './refusal-kit.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { modelAccountsPage } from './sweep-model-accounts.ts'
import { CLIENT_ID, central } from './sweep-replies.ts'
import { withTreatments } from './sweep-treatment-states.ts'

const API = `/api/companies/${COMPANY.id}`
const MODEL_ACCOUNTS = `/${COMPANY.nickname}/settings/model-accounts`

const ACCOUNTS = many(16, (at) =>
  ModelAccount.parse({
    id: `22222222-2222-4222-8222-2222222222${at}`,
    owner: 'company',
    kind: 'api_key',
    provider: 'anthropic',
    label: `Conta ${at}`,
    position: Number(at) - 1,
    state: 'ready',
    limitedUntil: null,
    kindOff: false,
    hint: 'x7Qa',
    linkedBy: 'Ana Lima',
    linkedAt: '2026-10-19T12:00:00.000Z',
    assignees: [],
  }),
)
const [FIRST_ACCOUNT] = ACCOUNTS
const LAST_ACCOUNT = ACCOUNTS.at(-1)
assert.ok(FIRST_ACCOUNT !== undefined && LAST_ACCOUNT !== undefined)
const CHAIN = many(30, (at) => ModelId.parse(`anthropic/claude-modelo-${at}`))

/** Sixteen accounts in one queue and thirty models in the switch: a page longer than the window. */
export function longAccounts(): Replies {
  return {
    ...withTreatments(),
    ...modelAccountsPage(COMPANY.id, true),
    [`GET ${API}/model-accounts`]: ok(listModelAccounts, {
      company: ACCOUNTS,
      mine: [],
      order: [],
      kinds: [],
      defaults: { company: null, mine: null, start: null, companyStart: null },
      choices: { mine: [], company: [] },
      fallback: { enabled: true, chain: CHAIN },
      usableProviders: [],
      mayManage: true,
    }),
  }
}

/** The menu of the account named `label`, opened, and the item chosen. */
export async function fromMenu(page: Page, label: string, item: string) {
  await reach(page, page.getByRole('button', { name: `Mais ações para ${label}` }))
  await reach(page, page.getByRole('menuitem', { name: item }))
}

export const MODEL_ACCOUNT_WRITES: Write[] = [
  {
    title: 'o nome de uma conta no fim da fila',
    path: MODEL_ACCOUNTS,
    replies: longAccounts,
    refused: `PATCH ${API}/model-accounts/${LAST_ACCOUNT.id}`,
    async control(page: Page) {
      await fromMenu(page, LAST_ACCOUNT.label, 'Renomear')
      await page.getByRole('textbox', { name: /Novo nome/ }).fill('Outro nome')
      return atBottomEdge(page.getByRole('button', { name: 'Salvar nome' }))
    },
  },
  {
    title: 'Pausar a conta do fim da fila',
    path: MODEL_ACCOUNTS,
    replies: longAccounts,
    refused: `PATCH ${API}/model-accounts/${LAST_ACCOUNT.id}`,
    async control(page: Page) {
      await reach(page, page.getByRole('button', { name: `Mais ações para ${LAST_ACCOUNT.label}` }))
      return page.getByRole('menuitem', { name: 'Pausar' })
    },
  },
  {
    title: 'Dar a pessoas',
    path: MODEL_ACCOUNTS,
    replies: longAccounts,
    refused: `PUT ${API}/model-accounts/${FIRST_ACCOUNT.id}/assignees`,
    async control(page: Page) {
      await fromMenu(page, FIRST_ACCOUNT.label, 'Dar a pessoas…')
      const dialog = page.getByRole('alertdialog')
      await reach(page, dialog.getByRole('checkbox', { name: 'Nome Completo Muito Comprido' }))
      return dialog.getByRole('button', { name: 'Salvar' })
    },
  },
  {
    title: 'descer uma conta no meio da fila',
    path: MODEL_ACCOUNTS,
    replies: longAccounts,
    refused: `PUT ${API}/model-account-orders/company/anthropic`,
    async control(page: Page) {
      const account = ACCOUNTS[9]
      assert.ok(account !== undefined)
      // On a phone the order lives in the row's menu.
      if ((page.viewportSize()?.width ?? 0) < 640) {
        await reach(page, page.getByRole('button', { name: `Mais ações para ${account.label}` }))
        return page.getByRole('menuitem', { name: 'Descer' })
      }
      return atBottomEdge(page.getByRole('button', { name: `Descer ${account.label}` }))
    },
  },
  {
    title: 'descer um modelo no fim da troca automática',
    path: MODEL_ACCOUNTS,
    replies: longAccounts,
    refused: `PUT ${API}/model-fallback`,
    async control(page: Page) {
      return atBottomEdge(page.getByRole('button', { name: /^Descer .*29$/ }))
    },
  },
  {
    title: 'os tipos de conta de um cliente',
    path: `/operations/clients/${CLIENT_ID}`,
    replies: (): Replies => central('ACTIVE'),
    refused: `PUT /api/clients/${CLIENT_ID}/account-kinds`,
    async control(page: Page) {
      return atBottomEdge(page.getByRole('checkbox', { name: 'Assinatura ChatGPT' }))
    },
  },
]
