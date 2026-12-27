import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { atRest } from './at-rest.ts'
import { createHarness, DESKTOP, PHONE, reachOf, touching } from './layout-harness.ts'
import { STATES } from './sweep-states.ts'

// The height of a row, a menu item and a rail tile under touch and with a mouse.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

test('num toque as linhas e os itens têm 44 px; com o mouse ficam em 32 (V58)', async () => {
  // The member's Início lists conversations, none in the sweep; a Projeto's sidebar lists its places.
  const home = STATES.find((each) => each.name === 'Projeto, Sobre do membro')
  assert.ok(home, 'the sweep lacks the member in a Projeto')
  const page = await harness.open(home.path, { viewport: DESKTOP, replies: home.replies })
  await home.settle(page)
  await page.getByRole('button', { name: /^Conta de / }).click()
  await touching(page)
  await atRest(page)
  const rows = await page
    .locator('[data-slot=sidebar-menu-item] > a')
    .evaluateAll((all) => all.map((one) => one.getBoundingClientRect().height))
  assert.ok(rows.length > 0, 'the sidebar has no rows')
  assert.ok(rows.includes(44), 'no sidebar row is 44 px under touch')
  assert.ok(!rows.includes(32), 'a sidebar row stayed 32 px under touch')
  const item = await page.getByRole('menuitem', { name: 'Sair do Conexus' }).boundingBox()
  assert.equal(item?.height, 44, 'a menu item is not 44 px under touch')
  await page.close()

  const mouse = await harness.open(home.path, { viewport: DESKTOP, replies: home.replies })
  await home.settle(mouse)
  const fine = await mouse
    .locator('[data-slot=sidebar-menu-item] > a')
    .evaluateAll((all) => all.map((one) => one.getBoundingClientRect().height))
  assert.ok(fine.includes(32), 'no sidebar row is 32 px with a mouse')
  assert.ok(!fine.includes(44), 'a sidebar row is 44 px with a mouse')
  await mouse.getByRole('button', { name: /^Conta de / }).click()
  await atRest(mouse)
  const fineItem = await mouse.getByRole('menuitem', { name: 'Sair do Conexus' }).boundingBox()
  assert.equal(fineItem?.height, 32, 'a menu item is not 32 px with a mouse')
  await mouse.close()

  const rail = await harness.open(home.path, {
    viewport: { width: 800, height: 900 },
    replies: home.replies,
  })
  await home.settle(rail)
  const column = rail.locator('[data-slot=sidebar-rail-column]')
  const tile = column.getByRole('link', { name: 'Início', exact: true })
  await tile.waitFor()
  const fineBox = await tile.boundingBox()
  assert.equal(fineBox?.height, 50, 'the collapsed rail has no 50 px tile with a mouse')
  assert.equal(
    await rail.locator('[data-sidebar=sidebar]').evaluate((one) => getComputedStyle(one).display),
    'none',
    'the list is not collapsed below 1024 px',
  )
  await touching(rail)
  const reach = await reachOf(tile)
  const touchBox = await tile.boundingBox()
  assert.equal(touchBox?.height, 50, 'a collapsed rail tile changed size under touch')
  assert.ok(
    (touchBox?.height ?? 0) + reach.up + reach.down >= 44 &&
      (touchBox?.width ?? 0) + reach.left + reach.right >= 44,
    'a collapsed rail tile reaches less than 44 under touch',
  )
  await rail.close()
})

test('num toque a aba, o passo do caminho e o fato têm 44 px de alcance', async () => {
  const page = await harness.open('/pieces', { viewport: PHONE, replies: {} })
  await touching(page)
  await atRest(page)
  function piece(file: string) {
    return page.locator(`[data-file="${file}"] [data-band=light]`)
  }
  const tabs = await piece('tabs.tsx').getByRole('tab').all()
  const step = page.locator('[data-slot=breadcrumb-link]').first()
  for (const target of [...tabs, step]) {
    await target.evaluate((one) => one.scrollIntoView({ block: 'center' }))
    const box = await target.boundingBox()
    const reach = await reachOf(target)
    const name = await target.textContent()
    assert.ok(box && box.height + reach.up + reach.down >= 44, `${name} reaches less than 44`)
  }
  const fact = await piece('fact.tsx').locator('dl > div').first().boundingBox()
  assert.ok((fact?.height ?? 0) >= 44, 'a fact row is not 44 px under touch')
  await page.close()
})
