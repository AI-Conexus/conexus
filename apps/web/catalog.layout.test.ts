import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { getCompany } from '@conexus/hub-api'
import { atRest } from './at-rest.ts'
import { createHarness, DESKTOP, ok, PHONE } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { mayOf } from './src/platform/test-may.ts'
import { withCatalog } from './sweep-catalog-replies.ts'
import { FOLDER_STATES } from './sweep-folder-states.ts'

// The Catálogo's tree in a real browser: at 390 px it opens over the page from "Ver a árvore do
// catálogo" and the page does not scroll sideways (criterion 12 of the Dados card); at 1366 its
// branches draw no line and its rows are 32 px (card #2265, criterion 12).
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

test('a 390 px, o botão abre a árvore por cima e a página não rola de lado', async () => {
  const state = FOLDER_STATES.find((one) => one.name === 'Dados, uma pasta da Prata com tabelas')
  assert.ok(state, 'no sweep state for a Silver folder')
  const root = state.path.split('?')[0] ?? state.path
  const page = await harness.open(root, { viewport: PHONE, replies: state.replies })
  await page.getByRole('button', { name: 'Ver a árvore do catálogo' }).click()
  await page.getByRole('searchbox', { name: 'Buscar nos dados' }).waitFor()
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  )
  assert.equal(sideways, false)
  assert.deepEqual(page.problems, [])
  await page.close()
})

test('a árvore sem linha: nenhum ramo desenha borda à esquerda, e cada linha tem 32 px (critério 12)', async () => {
  const state = FOLDER_STATES.find((one) => one.name === 'Dados, uma pasta da Prata com tabelas')
  assert.ok(state, 'no sweep state for a Silver folder')
  const page = await harness.open(state.path, { viewport: DESKTOP, replies: state.replies })
  const tree = page.getByRole('navigation', { name: 'Dados' })
  await state.settle(page)
  await tree.getByRole('button', { name: 'Abrir ou fechar Prata' }).waitFor()
  await atRest(page)
  const branches = await tree
    .locator('[data-slot=sidebar-menu-sub]')
    .evaluateAll((all) => all.map((one) => getComputedStyle(one).borderLeftWidth))
  assert.ok(branches.length > 0, 'the open folder draws no branch')
  assert.deepEqual(new Set(branches), new Set(['0px']))
  const rows = await tree
    .locator('[data-slot=sidebar-menu-button], [data-slot=sidebar-menu-sub-button]')
    .evaluateAll((all) => all.map((one) => one.getBoundingClientRect().height))
  assert.deepEqual(new Set(rows), new Set([32]))
  assert.deepEqual(page.problems, [])
  await page.close()
})

// The row notes and the waiting proposal stay the treatment's read, for who proposes treatments.
test('uma leitura: a árvore, a camada e a pasta saem do catálogo, sem as listas inteiras (critério 16)', async () => {
  const state = FOLDER_STATES.find((one) => one.name === 'Dados, uma pasta da Prata com tabelas')
  assert.ok(state, 'no sweep state for a Silver folder')
  const replies = withCatalog(state.replies)
  const only = Object.fromEntries(
    Object.entries(replies).filter(([key]) => !/(lake-tables|\/folders)$/.test(key)),
  )
  const page = await harness.open(state.path, { viewport: DESKTOP, replies: only })
  await state.settle(page)
  await page
    .getByRole('navigation', { name: 'Dados' })
    .getByRole('button', { name: 'Abrir ou fechar Prata' })
    .waitFor()
  await atRest(page)
  const asked = page.seen
    .map((one) => one.path)
    .filter((path) => /(lake-tables|\/folders)$/.test(path))
  assert.deepEqual(asked, [])
  assert.deepEqual(page.problems, [])
  await page.close()
})

test('uma leitura: o membro não lê a lista de tratadas (critério 16)', async () => {
  const state = FOLDER_STATES.find((one) => one.name === 'Dados, uma pasta da Prata com tabelas')
  assert.ok(state, 'no sweep state for a Silver folder')
  const replies = withCatalog(state.replies)
  const page = await harness.open(state.path, {
    viewport: DESKTOP,
    replies: {
      ...replies,
      [`GET /api/companies/${COMPANY.id}`]: ok(getCompany, {
        company: COMPANY,
        role: 'member',
        mayInviteAs: [],
        may: mayOf('member'),
      }),
    },
  })
  await state.settle(page)
  await atRest(page)
  const asked = page.seen
    .map((one) => one.path)
    .filter((path) => /(data\/treated|lake-tables|\/folders)$/.test(path))
  assert.deepEqual(asked, [])
  assert.deepEqual(page.problems, [])
  await page.close()
})
