import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  getTreatmentModel,
  listTreatedTables,
  TreatedTables,
  TreatmentModel,
} from '@conexus/hub-api'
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
import {
  MODEL,
  MODEL_ID,
  TABLES,
  TREATMENT_STATES,
  withTreatments,
} from './sweep-treatment-states.ts'

const harness = createHarness(import.meta.dirname, { scrollbars: 'classic' })
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const PAGES = ['Dados, a tabela tratada', 'Dados, a página do tratamento']

for (const name of PAGES) {
  for (const viewport of [DESKTOP, PHONE, SMALL_PHONE]) {
    test(`${name}: a faixa de abas não rola na vertical e mostra a linha da aba ativa em ${viewport.width}px`, async () => {
      const state = TREATMENT_STATES.find((one) => one.name === name)
      assert.ok(state, `no sweep state named ${name}`)
      const page = await harness.open(state.path, { viewport, replies: state.replies })
      const tabs = page.getByRole('tablist')
      await tabs.waitFor()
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
        const hitOnUnderline = document.elementFromPoint(box.left + box.width / 2, box.bottom + 0.5)
        const upAndDown = scrollers.filter((one) => one.scrollHeight > one.clientHeight).length
        const sideways = scrollers.filter((one) => one.scrollWidth > one.clientWidth).length
        last.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        return {
          upAndDown,
          sideways,
          lineShown: hitOnUnderline === active,
          ruleAcross: list.getBoundingClientRect().width >= (list.parentElement?.clientWidth ?? 0),
          lastReached: last.getBoundingClientRect().right <= window.innerWidth + 0.5,
          pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        }
      })
      assert.deepEqual(drawn, {
        upAndDown: 0,
        sideways: viewport === SMALL_PHONE ? 1 : 0,
        lineShown: true,
        ruleAcross: true,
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

function middle(box: { y: number; height: number }) {
  return box.y + box.height / 2
}

test(`a página do tratamento sem descrição alinha as ações ao título em ${DESKTOP.width}px`, async () => {
  const api = `/api/companies/${COMPANY.id}/data/treated`
  const tables = TABLES.tables.map((one) =>
    one.layer === 'gold' ? { ...one, lastRun: null } : one,
  )
  const page = await harness.open(`/companies/${COMPANY.id}/data/business/${MODEL_ID}`, {
    viewport: DESKTOP,
    replies: {
      ...withTreatments(),
      [`GET ${api}`]: ok(listTreatedTables, TreatedTables.parse({ ...TABLES, tables })),
      [`GET ${api}/models/${MODEL_ID}`]: ok(
        getTreatmentModel,
        TreatmentModel.parse({ ...MODEL, description: '' }),
      ),
    },
  })
  const title = page.getByRole('heading', { level: 1 })
  await title.waitFor()
  const actions = page.locator('[data-slot="page-header-actions"]')
  const [heading, row] = await Promise.all([title.boundingBox(), actions.boundingBox()])
  assert.ok(heading && row, 'the title and the actions are drawn')
  assert.ok(Math.abs(middle(heading) - middle(row)) <= 1, 'the actions sit on the title line')
  assert.deepEqual(page.problems, [])
  await page.close()
})
