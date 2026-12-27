import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { ListedFolder, listDataGrants, listLakeFolders } from '@conexus/contracts'
import { createHarness, DESKTOP, ok, PHONE } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { ACCESS_STATES } from './sweep-access-states.ts'

// Configurações, Acessos in a real browser: the small follow-ups of the folders card (#2174).
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const API = `/api/companies/${COMPANY.id}`
const PAGE = `/${COMPANY.nickname}/settings/access`

/** A folder of Prata with a subfolder and tables directly in it, beside the world of the sweep. */
function nested() {
  const state = ACCESS_STATES[0]
  assert.ok(state)
  return {
    ...state.replies,
    [`GET ${API}/lake-layers/silver/folders`]: ok(listLakeFolders, [
      ListedFolder.parse({ path: 'sankhya', tables: ['sankhya__notas', 'sankhya__pedidos'] }),
      ListedFolder.parse({ path: 'sankhya__norte', tables: [] }),
    ]),
    [`GET ${API}/data-grants`]: ok(listDataGrants, { targets: [], apps: [] }),
  }
}

test('por grupo ou pessoa: uma tabela direta da pasta fica à altura da subpasta, não mais dentro', async () => {
  const page = await harness.open(`${PAGE}?layer=silver`, { viewport: DESKTOP, replies: nested() })
  await page.getByRole('combobox', { name: 'Grupo ou pessoa' }).click()
  await page.getByRole('option', { name: 'Empresa toda' }).click()
  await page.getByRole('combobox', { name: 'Acesso à camada Prata' }).click()
  await page.getByRole('option', { name: 'Escolher tabelas' }).click()
  const tree = page.getByRole('list', { name: 'Prata' })
  const boxes = await tree
    .getByRole('checkbox')
    .evaluateAll((all) =>
      all.map((one) => [one.getAttribute('aria-label'), Math.round(one.getBoundingClientRect().x)]),
    )
  const left = new Map(boxes.map(([label, x]) => [label, x]))
  const subfolder = left.get('norte')
  assert.ok(typeof subfolder === 'number' && subfolder > Number(left.get('sankhya')))
  assert.deepEqual([left.get('Notas e pedidos'), left.get('Pedidos')], [subfolder, subfolder])
  assert.deepEqual(page.problems, [])
  await page.close()
})

test('por lugar: Enter num lugar da árvore deixa o foco nele', async () => {
  const state = ACCESS_STATES[0]
  assert.ok(state)
  const page = await harness.open(state.path, { viewport: DESKTOP, replies: state.replies })
  await state.settle(page)
  const tree = page.getByRole('navigation', { name: 'Onde dar acesso' })
  const link = tree.getByRole('link', { name: 'Prata' })
  await link.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('heading', { name: 'Quem lê Prata', exact: true }).waitFor()
  assert.equal(await link.evaluate((one) => one === document.activeElement), true)
  assert.deepEqual(page.problems, [])
  await page.close()
})

test('no celular, a primeira coluna de Acessos não parte um nome no meio da palavra', async () => {
  const state = ACCESS_STATES[0]
  assert.ok(state)
  for (const width of [390, 320]) {
    const page = await harness.open(state.path, {
      viewport: { width, height: 844 },
      replies: state.replies,
    })
    await state.settle(page)
    const broken = await page.evaluate(() => {
      const found: string[] = []
      for (const cell of document.querySelectorAll('tbody td:first-child')) {
        const walk = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT)
        for (let node = walk.nextNode(); node !== null; node = walk.nextNode()) {
          for (const match of (node.textContent ?? '').matchAll(/\S+/g)) {
            const range = document.createRange()
            range.setStart(node, match.index)
            range.setEnd(node, match.index + match[0].length)
            if (range.getClientRects().length > 1) found.push(match[0])
          }
        }
      }
      const scrolled = [...document.querySelectorAll('[data-slot=table-container]')].map(
        (one) => one.scrollWidth - one.clientWidth,
      )
      return { found, scrolled, over: document.documentElement.scrollWidth }
    })
    assert.deepEqual(broken, { found: [], scrolled: [0, 0], over: width }, `${width}px`)
    await page.close()
  }
})
