import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { listNotifications } from '@conexus/contracts'
import { atRest } from './at-rest.ts'
import { owner } from './frame-replies.ts'
import { createHarness, ok, PHONE, SMALL_PHONE, sessionReply } from './layout-harness.ts'
import { ANA, COMPANY } from './src/lib/fixtures.ts'
import { companies, LONG_EMAIL, LONG_NAME, projectsPage, startsOn } from './sweep-replies.ts'

// The phone's menus: the top bar's button and its unread dot (step 13.3, Opção 2B of the founder),
// and the menus its navigation opens.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

for (const viewport of [PHONE, SMALL_PHONE]) {
  test(`o menu do topo tem um ponto com não lidas e nenhum sem elas, em ${viewport.width}px`, async () => {
    for (const unread of [1, 0]) {
      const replies = {
        ...owner(),
        [`GET /api/companies/${COMPANY.id}/notifications`]: ok(listNotifications, {
          notifications: [],
          unread,
          next: { kind: 'END' },
        }),
      }
      const page = await harness.open(`/${COMPANY.nickname}`, { viewport, replies })
      const menu = page.locator('[data-sidebar=trigger]')
      const dot = menu.locator('[data-slot=sidebar-trigger-dot]')
      if (unread === 0) {
        await page.getByRole('button', { name: 'Abrir navegação', exact: true }).waitFor()
        assert.equal(await dot.count(), 0)
      } else {
        await page
          .getByRole('button', { name: 'Abrir navegação, 1 notificação não lida', exact: true })
          .waitFor()
        await dot.waitFor()
        const box = await dot.boundingBox()
        assert.ok(box && box.x + box.width <= viewport.width, 'the dot leaves the screen')
      }
      await page.close()
    }
  })
}

for (const viewport of [PHONE, SMALL_PHONE]) {
  test(`um menu com um nome comprido fica dentro da tela, em ${viewport.width}px`, async () => {
    const id = '0'.repeat(32)
    const replies = {
      ...companies(
        [
          { name: LONG_NAME, role: 'owner' },
          { name: `${LONG_NAME} Filial`, role: 'admin' },
        ],
        false,
      ),
      ...projectsPage(id),
      ...startsOn(id),
      'GET /api/auth/get-session': sessionReply({ ...ANA, name: LONG_NAME, email: LONG_EMAIL }),
    }
    for (const name of [/^Trocar de empresa/, /^Conta de /]) {
      const page = await harness.open('/empresa-teste', { viewport, replies })
      await page.locator('[data-sidebar=trigger]').click()
      await page.getByRole('button', { name }).click()
      const menu = page.getByRole('menu')
      await menu.waitFor()
      await atRest(page)
      const box = await menu.boundingBox()
      assert.ok(
        box && box.x >= 0 && box.x + box.width <= viewport.width,
        `the menu ${name.source} leaves the screen: ${JSON.stringify(box)}`,
      )
      await page.close()
    }
  })
}
