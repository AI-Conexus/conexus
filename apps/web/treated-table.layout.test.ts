import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { readCompanyData } from '@conexus/contracts'
import type { Locator } from 'playwright-core'
import { atRest } from './at-rest.ts'
import {
  createHarness,
  DESKTOP,
  ok,
  PHONE,
  reachOf,
  SMALL_PHONE,
  touching,
} from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { FOLDER_STATES, LONG_NAME } from './sweep-folder-states.ts'
import { TREATMENT_STATES, withGoldRun } from './sweep-treatment-states.ts'

const harness = createHarness(import.meta.dirname, { scrollbars: 'classic' })
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const PAGES = ['Dados, a tabela tratada', 'Dados, a tabela do Ouro']

for (const name of PAGES) {
  for (const viewport of [DESKTOP, PHONE, SMALL_PHONE]) {
    test(`${name}: a faixa de abas não rola na vertical e mostra a marca da aba ativa em ${viewport.width}px`, async () => {
      const state = TREATMENT_STATES.find((one) => one.name === name)
      assert.ok(state, `no sweep state named ${name}`)
      const page = await harness.open(state.path, { viewport, replies: state.replies })
      const tabs = page.getByRole('tablist')
      await tabs.waitFor()
      // The thumb is placed and slides after the tabs are drawn.
      await atRest(page)
      const drawn = await tabs.evaluate((list) => {
        const strip: Element[] = []
        for (
          let element: Element | null = list;
          element !== null && element.getAttribute('data-slot') !== 'tabs';
          element = element.parentElement
        )
          strip.push(element)
        const scrollers = strip.filter(
          (element) => getComputedStyle(element).overflowY !== 'visible',
        )
        const active = list.querySelector('[role=tab][aria-selected=true]')
        const last = [...list.querySelectorAll('[role=tab]')].at(-1)
        if (!active || !last) throw new Error('the strip has no tabs')
        const box = active.getBoundingClientRect()
        const thumb = list.querySelector('[data-slot=tabs-indicator]')?.getBoundingClientRect()
        const upAndDown = scrollers.filter((one) => one.scrollHeight > one.clientHeight).length
        const sideways = scrollers.filter((one) => one.scrollWidth > one.clientWidth).length
        last.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        return {
          upAndDown,
          sideways,
          thumbUnderActive:
            thumb !== undefined &&
            Math.abs(thumb.left - box.left) <= 1 &&
            Math.abs(thumb.width - box.width) <= 1,
          lastReached: last.getBoundingClientRect().right <= window.innerWidth + 0.5,
          pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        }
      })
      assert.deepEqual(drawn, {
        upAndDown: 0,
        sideways: viewport === SMALL_PHONE ? 1 : 0,
        thumbUnderActive: true,
        lastReached: true,
        pageOverflow: 0,
      })
      assert.deepEqual(page.problems, [])
      await page.close()
    })
  }
}

test(`o nome do SQL de 60 letras quebra em ${PHONE.width}px, e o botão de copiar fica ao alcance do dedo`, async () => {
  const state = FOLDER_STATES.find((one) => one.name.includes('nome comprido'))
  assert.ok(state, 'no sweep state with the long name')
  const page = await harness.open(state.path, { viewport: PHONE, replies: state.replies })
  await touching(page)
  const copy = page.getByRole('button', { name: `Copiar silver.${LONG_NAME}` })
  await copy.waitFor()
  const drawn = await copy.evaluate((button) => {
    const name = button.parentElement?.querySelector('code')
    if (!name) throw new Error('the SQL name beside the button')
    const path = document.querySelector('[data-slot="breadcrumb"]')
    if (!path) throw new Error('the path')
    return {
      nameInside: name.getBoundingClientRect().right <= window.innerWidth + 0.5,
      nameNotScrolled: name.scrollWidth <= name.clientWidth,
      pathInside: path.getBoundingClientRect().right <= window.innerWidth + 0.5,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })
  assert.deepEqual(drawn, {
    nameInside: true,
    nameNotScrolled: true,
    pathInside: true,
    pageOverflow: 0,
  })
  const box = await copy.boundingBox()
  assert.ok(box, 'the copy button is drawn')
  const reach = await reachOf(copy)
  assert.ok(box.height + reach.up + reach.down >= 44, 'the press reaches 44 px tall')
  assert.ok(box.width + reach.left + reach.right >= 44, 'the press reaches 44 px wide')
  assert.deepEqual(page.problems, [])
  await page.close()
})

// A phone shows the rows first (#2291): the actions take one line, so a touch screen, whose rows
// are 44 px, shows clearly more than the eight it did.
test(`no celular, a tabela da Prata mostra as linhas primeiro em ${PHONE.width}px`, async () => {
  const state = TREATMENT_STATES.find((one) => one.name === 'Dados, a tabela tratada')
  assert.ok(state, 'no sweep state of the treated table')
  const page = await harness.open(state.path, {
    viewport: PHONE,
    replies: {
      ...state.replies,
      [`POST /api/companies/${COMPANY.id}/data/read`]: ok(readCompanyData, {
        kind: 'ROWS',
        columns: [{ name: 'nunota', type: 'inteiro' }],
        rows: Array.from({ length: 40 }, (_, at) => [String(at)]),
        more: true,
        copiedAt: '2026-11-02T13:02:14.000Z',
      }),
    },
  })
  await touching(page)
  await page.getByRole('grid').waitFor()
  for (const name of [
    'Abrir o tratamento',
    'Consultar',
    'Mover',
    'Acessos',
    'Detalhes da tabela',
  ]) {
    const action = page.getByRole('link', { name }).or(page.getByRole('button', { name }))
    await action.first().waitFor()
  }
  const drawn = await page.evaluate(() => {
    const actions = document.querySelector('[data-slot=page-header-actions]')
    const scroller = document.querySelector('[role=grid]')?.parentElement
    if (!actions || !scroller) throw new Error('the header actions and the grid')
    const floor = Math.min(scroller.getBoundingClientRect().bottom, window.innerHeight)
    const rows = [...scroller.querySelectorAll('tbody tr')]
    // Each control of the line but the main one is the square of an icon, with no word drawn.
    const spilled = [...actions.querySelectorAll('a, button')].filter((one) => {
      const box = one.getBoundingClientRect()
      const icon =
        Math.abs(box.width - box.height) < 1 && one instanceof HTMLElement && one.innerText === ''
      return !icon && one.textContent !== 'Consultar'
    })
    return {
      spilled: spilled.map((one) => one.getAttribute('aria-label')),
      actionLines: new Set(
        [...actions.children].map((one) => Math.round(one.getBoundingClientRect().top)),
      ).size,
      rows: rows.filter((row) => row.getBoundingClientRect().bottom <= floor + 0.5).length,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })
  assert.deepEqual(
    { ...drawn, rows: drawn.rows >= 10 },
    { spilled: [], actionLines: 1, rows: true, pageOverflow: 0 },
    `${drawn.rows} rows shown`,
  )
  assert.deepEqual(page.problems, [])
  await page.close()
})

// The details panel of a treated table keeps every value inside it and inside the window: a long
// run sentence wraps instead of running past the edge.
for (const name of PAGES) {
  test(`${name}: o painel aberto não corta nenhum valor em ${DESKTOP.width}px`, async () => {
    const state = TREATMENT_STATES.find((one) => one.name === name)
    assert.ok(state, `no sweep state named ${name}`)
    const page = await harness.open(state.path, { viewport: DESKTOP, replies: state.replies })
    await page.getByRole('button', { name: 'Detalhes da tabela' }).click()
    const panel = page.getByRole('complementary', { name: 'Detalhes da tabela' })
    await panel.waitFor()
    const cut = await panel.evaluate((aside) => {
      const edge = aside.getBoundingClientRect()
      const width = document.documentElement.clientWidth
      const inside = [...aside.querySelectorAll('dd')].filter((value) => {
        const box = value.getBoundingClientRect()
        return box.right > edge.right + 1 || value.scrollWidth > value.clientWidth
      })
      return {
        values: inside.map((value) => value.textContent),
        pastWindow: Math.max(0, edge.right - width),
      }
    })
    assert.deepEqual(cut, { values: [], pastWindow: 0 })
    assert.deepEqual(page.problems, [])
    await page.close()
  })
}

/** The computed colour of one line of the Ouro's table after `lastRun`, beside the danger colour. */
async function goldColour(lastRun: unknown, sentence: (main: Locator) => Locator) {
  const state = TREATMENT_STATES.find((one) => one.name === 'Dados, a tabela do Ouro')
  assert.ok(state)
  const page = await harness.open(state.path, { viewport: DESKTOP, replies: withGoldRun(lastRun) })
  const line = sentence(page.getByRole('main'))
  await line.waitFor()
  const colour = await line.evaluate((element) => {
    const probe = element.appendChild(document.createElement('span'))
    probe.style.color = 'var(--color-danger-text)'
    const danger = getComputedStyle(probe).color
    probe.remove()
    return { danger, own: getComputedStyle(element).color }
  })
  await page.close()
  return colour
}

test('no Ouro, só a rodada que falhou sai na cor de perigo', async () => {
  const at = '2026-11-26T17:05:00.000Z'
  const failed = await goldColour(
    { status: 'FAILED', failure: 'COLUMN_NOT_FOUND', line: 3, at },
    (main) => main.getByRole('alert'),
  )
  const built = await goldColour({ status: 'BUILT', rows: 9_120, at }, (main) =>
    main.getByText(/^9\.120 linhas/),
  )
  assert.equal(failed.own, failed.danger)
  assert.notEqual(built.own, built.danger)
})

test('um nome que abre outra página leva o sinal "›", fora do nome acessível', async () => {
  const state = TREATMENT_STATES.find((one) => one.name === 'Dados, a tabela do Ouro')
  assert.ok(state, 'no sweep state of the Ouro table')
  const list = state.path.replace(/\/data\/.*$/, '/data/treatments')
  const page = await harness.open(list, { viewport: DESKTOP, replies: state.replies })
  const name = page.getByRole('link', { name: 'venda', exact: true })
  await name.waitFor()
  assert.match(await name.evaluate((one) => getComputedStyle(one, '::after').content), /›/)
  assert.equal(await name.textContent(), 'venda')
  await page.close()
})

test(`no celular, voltar, caminho e árvore cabem numa linha em ${PHONE.width}px`, async () => {
  const state = TREATMENT_STATES.find((one) => one.name === 'Dados, a tabela tratada')
  assert.ok(state, 'no sweep state of the treated table')
  const page = await harness.open(state.path, { viewport: PHONE, replies: state.replies })
  const back = page.getByRole('link', { name: 'Voltar', exact: true })
  const tree = page.getByRole('button', { name: 'Ver a árvore do catálogo' })
  const path = page.getByRole('navigation', { name: 'breadcrumb' })
  for (const one of [back, tree, path]) await one.waitFor()
  const [backBox, treeBox, pathBox] = await Promise.all(
    [back, tree, path].map((one) => one.boundingBox()),
  )
  assert.ok(backBox && treeBox && pathBox, 'the three are drawn')
  function middle(box: { y: number; height: number }) {
    return box.y + box.height / 2
  }
  assert.ok(Math.abs(middle(backBox) - middle(treeBox)) <= 1, 'the way back is beside the tree')
  assert.ok(Math.abs(middle(pathBox) - middle(treeBox)) <= 1, 'the path is beside the tree')
  assert.ok(pathBox.height <= 28, `the path is one line, not ${pathBox.height}px`)
  assert.ok(pathBox.x + pathBox.width <= PHONE.width, 'the path ends inside the screen')
  await page.close()
})

test(`no celular, um caminho longo junta os passos do meio em "…", a ${PHONE.width}px`, async () => {
  const state = FOLDER_STATES.find(
    (one) => one.name === 'Dados, uma tabela da Prata de nome comprido em duas pastas',
  )
  assert.ok(state, 'no sweep state of the long path')
  const page = await harness.open(state.path, { viewport: PHONE, replies: state.replies })
  await touching(page)
  const path = page.getByRole('navigation', { name: 'breadcrumb' })
  const more = path.getByRole('button', { name: 'Passos do meio' })
  await more.waitFor()
  const first = path.getByRole('link', { name: 'Dados', exact: true })
  for (const one of [first, more, page.getByRole('link', { name: 'Voltar', exact: true })]) {
    const box = await one.boundingBox()
    assert.ok(box, 'the step is drawn')
    const reach = await reachOf(one)
    assert.ok(box.height + reach.up + reach.down >= 44, 'the press reaches 44 px tall')
    assert.ok(box.width + reach.left + reach.right >= 40, 'the press reaches across its step')
  }
  assert.equal(await first.evaluate((one) => one.scrollWidth <= one.clientWidth), true)
  const drawn = await path.boundingBox()
  assert.ok(drawn && drawn.height <= 28 && drawn.x + drawn.width <= PHONE.width, 'one line')
  await more.press('Enter')
  for (const name of ['Prata', 'vendas', 'norte'])
    await page.getByRole('menuitem', { name, exact: true }).waitFor()
  await page.close()
})
