import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { AppAccessList } from '@conexus/contracts'
import { listAppAccess } from '@conexus/contracts'
import type { Page } from 'playwright-core'
import type { z } from 'zod'
import { createHarness, DESKTOP, failure, ok, PHONE } from './layout-harness.ts'
import { pointAndClick } from './layout-pointer.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { OWNER, PROJECT_ID, projectsPage } from './sweep-replies.ts'

// Quem usa o app, when someone else's change takes away the place a refused write was made from
// (card #2378): the row of a person removed, or the form once nobody is left to add. The list is
// longer than the screen, and what was refused must be in view where the person was looking.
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

// Enough people to pass the first screen, and one after Carla, so that the place of her row is told
// apart from the end of the list.
const OTHERS = Array.from({ length: 13 }, (_, index) => ({
  ...ON_THE_APP,
  personId: `person-${index + 1}`,
  name: `Pessoa ${index + 1}`,
  email: `pessoa-${index + 1}@example.test`,
}))
const LONG = [...OTHERS.slice(0, -1), ON_THE_APP, ...OTHERS.slice(-1)]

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

function roleOfCarla(page: Page) {
  return page.getByRole('combobox', { name: 'Papel de Carla Souza' })
}

async function changeRole(page: Page) {
  await pointAndClick(page, roleOfCarla(page))
  await pointAndClick(page, page.getByRole('option', { name: 'Gerente' }))
}

function personPicker(page: Page) {
  return page.getByRole('combobox', { name: 'Pessoa', exact: true })
}

function addMember(page: Page) {
  return page
    .locator('form', { has: personPicker(page) })
    .getByRole('button', { name: 'Dar acesso' })
}

const WRITES = [
  {
    title: 'trocar o papel de quem outra pessoa tirou do app',
    read: listed({ people: LONG }),
    next: listed({ people: OTHERS }),
    write: changeRole,
    place: roleOfCarla,
    edge: roleOfCarla,
    reread: (page: Page) => roleOfCarla(page).waitFor({ state: 'detached' }),
    // The sentence takes the removed row's place, right after the person listed before them.
    after: 'Pessoa 12',
  },
  {
    title: 'trocar o papel que outra pessoa já tinha trocado',
    read: listed({ people: LONG }),
    next: listed({
      people: LONG.map((one) =>
        one === ON_THE_APP ? { ...one, role: null, everyRole: true } : one,
      ),
    }),
    write: changeRole,
    place: roleOfCarla,
    edge: roleOfCarla,
    reread: (page: Page) => roleOfCarla(page).getByText('Todos os papéis').waitFor(),
    after: 'Carla Souza',
  },
  {
    title: 'pôr no app o último membro que faltava, já posto por outra pessoa',
    read: listed({ people: OTHERS, mayAddMembers: [CARLA] }),
    next: listed({ people: LONG }),
    async write(page: Page) {
      await pointAndClick(page, personPicker(page))
      await pointAndClick(page, page.getByRole('option', { name: CARLA.name }))
      await pointAndClick(page, addMember(page))
    },
    place: personPicker,
    edge: addMember,
    reread: (page: Page) => personPicker(page).waitFor({ state: 'detached' }),
    after: null,
  },
]

// slow: each case opens the built screens in a real browser; jsdom has no pointer to click with.
for (const viewport of [DESKTOP, PHONE]) {
  for (const { title, read, next, write, place, edge, reread, after } of WRITES) {
    test(`${title}: o aviso fica à vista, em ${viewport.width}px`, async () => {
      const replies = {
        ...OWNER,
        ...projectsPage(COMPANY.id),
        [`GET ${ACCESS}`]: read,
        [`PUT ${ACCESS}/${CARLA.personId}`]: failure('WRITE_STALE'),
      }
      const page = await harness.open(PAGE, { viewport, replies })
      await place(page).waitFor()
      // The control at the bottom edge, as one who scrolled just far enough to reach it.
      await edge(page).evaluate((one) => one.scrollIntoView({ block: 'end' }))
      replies[`GET ${ACCESS}`] = next
      await write(page)
      await reread(page)
      const notice = page.getByRole('alert')
      assert.equal(
        await notice.textContent({ timeout: 5_000 }),
        'Isto mudou depois que você abriu. Sua alteração não foi salva.',
      )
      const box = await notice.boundingBox()
      assert.ok(box !== null)
      const centre = box.y + box.height / 2
      assert.ok(
        centre > 0 && centre < viewport.height,
        `o aviso está fora da tela: centro em ${Math.round(centre)} de ${viewport.height}`,
      )
      if (after !== null) {
        const above = page.locator('tr', { has: notice }).locator('xpath=preceding-sibling::tr[1]')
        assert.match((await above.textContent()) ?? '', new RegExp(after))
      }
      await pointAndClick(page, page.getByRole('button', { name: 'Ver como está agora' }))
      await notice.waitFor({ state: 'detached' })
      assert.equal(page.seen.filter((one) => one.method === 'PUT').length, 1)
      await page.close()
    })
  }
}
