import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { getCompany } from '@conexus/hub-api'
import { atRest } from './at-rest.ts'
import { createHarness, DESKTOP, ok, PHONE } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { mayOf } from './src/platform/test-may.ts'
import { withCatalog } from './sweep-catalog-replies.ts'
import { DATA_STATES } from './sweep-data-states.ts'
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

const SILVER_FOLDER = 'Dados, uma pasta da Prata com tabelas'

function silverFolder() {
  const state = FOLDER_STATES.find((one) => one.name === SILVER_FOLDER)
  assert.ok(state, 'no sweep state for a Silver folder')
  return state
}

/** Clicks every arrow of the tree with the pointer, where a person would, and says it answered. */
async function clickEveryArrow(page: Awaited<ReturnType<typeof harness.open>>) {
  const arrows = page.locator('[data-sidebar=menu-action]').filter({ visible: true })
  const total = await arrows.count()
  assert.ok(total >= 3, `the tree draws ${total} arrows`)
  const before = page.url()
  for (let at = 0; at < total; at += 1) {
    const arrow = arrows.nth(at)
    await arrow.scrollIntoViewIfNeeded()
    const box = await arrow.boundingBox()
    assert.ok(box)
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    const label = await arrow.getAttribute('aria-label')
    const hit = await arrow.evaluate(
      (one, point) => one.contains(document.elementFromPoint(point.x, point.y)),
      centre,
    )
    assert.equal(hit, true, `the row covers the arrow "${label}"`)
    const open = await arrow.getAttribute('aria-expanded')
    await page.mouse.click(centre.x, centre.y)
    assert.notEqual(await arrow.getAttribute('aria-expanded'), open, `"${label}" did not toggle`)
    await page.mouse.click(centre.x, centre.y)
    assert.equal(await arrow.getAttribute('aria-expanded'), open, `"${label}" did not toggle back`)
    assert.equal(page.url(), before, `"${label}" left the page`)
  }
}

test('a seta da árvore recebe o clique do ponteiro, também na linha selecionada, e não troca de página', async () => {
  const state = silverFolder()
  const page = await harness.open(state.path, { viewport: DESKTOP, replies: state.replies })
  await state.settle(page)
  await atRest(page)
  await clickEveryArrow(page)
  assert.deepEqual(page.problems, [])
  await page.close()
})

test('a 390 px, a seta da árvore recebe o toque na gaveta aberta', async () => {
  const state = silverFolder()
  const page = await harness.open(state.path, { viewport: PHONE, replies: state.replies })
  await state.settle(page)
  await page.getByRole('button', { name: 'Ver a árvore do catálogo' }).click()
  await page.getByRole('searchbox', { name: 'Buscar nos dados' }).waitFor()
  await atRest(page)
  await clickEveryArrow(page)
  assert.deepEqual(page.problems, [])
  await page.close()
})

test('o ícone de uma tabela fica para dentro do ícone da pasta que a guarda', async () => {
  const state = silverFolder()
  const page = await harness.open(state.path, { viewport: DESKTOP, replies: state.replies })
  await state.settle(page)
  await atRest(page)
  const tree = page.getByRole('navigation', { name: 'Dados' })
  async function iconLeft(name: RegExp): Promise<number> {
    const box = await tree.getByRole('link', { name }).first().locator('svg').first().boundingBox()
    assert.ok(box, `no icon beside ${name}`)
    return box.x
  }
  const folder = await iconLeft(/^sankhya/)
  const table = await iconLeft(/sankhya__pedidos|^pedidos/)
  assert.ok(table > folder, `the table's icon is at ${table}, its folder's at ${folder}`)
  await page.close()
})

test('a espera de uma tabela do Bronze não encosta nas bordas da folha', async () => {
  const state = silverFolder()
  const held = Promise.withResolvers<void>()
  const read = `GET /api/companies/${COMPANY.id}/lake-layers/bronze/tables/sankhya__notas`
  const page = await harness.open(`/${COMPANY.nickname}/data/catalog?layer=bronze&folder=sankhya`, {
    viewport: DESKTOP,
    replies: { ...state.replies, [read]: { status: 404, hold: held.promise } },
  })
  await page.getByText('bronze.sankhya__notas').first().waitFor()
  await page
    .getByRole('main')
    .getByRole('cell', { name: /bronze\.sankhya__notas/ })
    .getByRole('link')
    .click()
  const waiting = page.getByRole('status', { name: 'Carregando' })
  await waiting.waitFor()
  const inside = await waiting.locator('> *').first().boundingBox()
  const sheet = await page.getByRole('main').boundingBox()
  assert.ok(inside && sheet)
  assert.ok(inside.x - sheet.x >= 16, `${inside.x - sheet.x} px from the sheet's left edge`)
  assert.ok(inside.y - sheet.y >= 16, `${inside.y - sheet.y} px from the sheet's top`)
  held.resolve()
  await page.close()
})

test('numa página de Projeto, a falha das linhas fica onde a tabela ficaria, sem margem dobrada', async () => {
  const state = DATA_STATES.find((one) => one.name === 'Dados, o banco do app que não respondeu')
  assert.ok(state, 'no sweep state for the rows that failed')
  const page = await harness.open(state.path, { viewport: DESKTOP, replies: state.replies })
  await state.settle(page)
  await atRest(page)
  const list = await page.getByRole('navigation', { name: 'Tabelas' }).boundingBox()
  const failure = await page.getByRole('main').getByRole('alert').boundingBox()
  assert.ok(list && failure)
  // The page's own margin is around both: beside the list only the gap between the two columns.
  assert.equal(failure.y, list.y, 'the failure starts below the list of tables')
  assert.equal(failure.x - (list.x + list.width), 24)
  await page.close()
})
