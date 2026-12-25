import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { AppAccessList } from '@conexus/hub-api'
import { listAppAccess } from '@conexus/hub-api'
import type { Page } from 'playwright-core'
import type { z } from 'zod'
import { createHarness, DESKTOP, failure, ok, PHONE } from './layout-harness.ts'
import { pointAndClick } from './layout-pointer.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { OWNER, PROJECT_ID, projectsPage } from './sweep-replies.ts'

// Quem usa o app, when someone else's change takes away the place a refused write was made from
// (card #2378): the row of a person removed, or the form once nobody is left to add.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const PAGE = `/${COMPANY.nickname}/projects/${PROJECT_ID}/access`
const ACCESS = `/api/companies/${COMPANY.id}/projects/${PROJECT_ID}/access`
const CARLA = { personId: 'person-carla', name: 'Carla Souza', email: 'carla@example.test' }
const ON_THE_APP = {
  ...CARLA,
  role: 'vendedor',
  everyRole: false,
  roleDeclared: true,
  grantedAt: '2026-10-28T12:00:00.000Z',
}

function listed(fields: Partial<z.input<typeof AppAccessList>>) {
  return ok(listAppAccess, {
    roles: [
      { name: 'vendedor', label: 'Vendedor' },
      { name: 'gerente', label: 'Gerente' },
    ],
    published: true,
    mayAddMembers: [],
    people: [],
    invitations: [],
    ...fields,
  })
}

const WRITES = [
  {
    title: 'trocar o papel de quem outra pessoa tirou do app',
    read: listed({ people: [ON_THE_APP] }),
    next: listed({}),
    async write(page: Page) {
      await pointAndClick(page, page.getByRole('combobox', { name: 'Papel de Carla Souza' }))
      await pointAndClick(page, page.getByRole('option', { name: 'Gerente' }))
    },
    place: (page: Page) => page.getByRole('combobox', { name: 'Papel de Carla Souza' }),
  },
  {
    title: 'pôr no app o último membro que faltava, já posto por outra pessoa',
    read: listed({ mayAddMembers: [CARLA] }),
    next: listed({ people: [ON_THE_APP] }),
    async write(page: Page) {
      await pointAndClick(page, page.getByRole('combobox', { name: 'Pessoa' }))
      await pointAndClick(page, page.getByRole('option', { name: CARLA.name }))
      const form = page.locator('form', { has: page.getByRole('combobox', { name: 'Pessoa' }) })
      await pointAndClick(page, form.getByRole('button', { name: 'Dar acesso' }))
    },
    place: (page: Page) => page.getByRole('combobox', { name: 'Pessoa' }),
  },
]

// slow: each case opens the built screens in a real browser; jsdom has no pointer to click with.
for (const viewport of [DESKTOP, PHONE]) {
  for (const { title, read, next, write, place } of WRITES) {
    test(`${title}: o aviso fica quando o lugar dele some, em ${viewport.width}px`, async () => {
      const replies = {
        ...OWNER,
        ...projectsPage(COMPANY.id),
        [`GET ${ACCESS}`]: read,
        [`PUT ${ACCESS}/${CARLA.personId}`]: failure('WRITE_STALE'),
      }
      const page = await harness.open(PAGE, { viewport, replies })
      await place(page).waitFor()
      replies[`GET ${ACCESS}`] = next
      await write(page)
      await place(page).waitFor({ state: 'detached' })
      const notice = page.getByRole('alert')
      assert.equal(
        await notice.textContent({ timeout: 5_000 }),
        'Isto mudou depois que você abriu. Sua alteração não foi salva.',
      )
      await pointAndClick(page, page.getByRole('button', { name: 'Ver como está agora' }))
      await notice.waitFor({ state: 'detached' })
      assert.equal(page.seen.filter((one) => one.method === 'PUT').length, 1)
      await page.close()
    })
  }
}
