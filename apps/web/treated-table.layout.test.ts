import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createHarness, DESKTOP, PHONE, reachOf, SMALL_PHONE, touching } from './layout-harness.ts'
import { FOLDER_STATES, LONG_NAME } from './sweep-folder-states.ts'
import { TREATMENT_STATES } from './sweep-treatment-states.ts'

const harness = createHarness(import.meta.dirname, { scrollbars: 'classic' })
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const PAGES = ['Dados, a tabela tratada', 'Dados, a tabela do Ouro']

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
