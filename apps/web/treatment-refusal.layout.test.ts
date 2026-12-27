import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  getTreatmentModel,
  listTreatedTables,
  TreatedTables,
  TreatmentModel,
} from '@conexus/contracts'
import type { Locator, Page } from 'playwright-core'
import type { Replies } from './layout-harness.ts'
import { createHarness, DESKTOP, failure, ok, PHONE } from './layout-harness.ts'
import { pointAndClick } from './layout-pointer.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { MODEL_ID, TABLES, withTreatments } from './sweep-treatment-states.ts'
import { TESTS } from './sweep-treatment-tests.ts'

// A proposal or an approval refused because someone else changed the treatment first (card #2379):
// the sentence and its button must be in view where the person was looking when it appears, on a
// card and a form that fit the screen and on ones that scroll.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const TREATED = `/api/companies/${COMPANY.id}/data/treated`
const PAGE = `/${COMPANY.nickname}/data/treatments/venda`
const STALE = 'Isto mudou depois que você abriu. Sua alteração não foi salva.'

const LENGTHS = {
  curto: { sql: 'select nunota from bronze.sankhya__notas', tests: [] },
  comprido: {
    sql: Array.from({ length: 60 }, (_, at) => `select ${at} from bronze.sankhya__notas`).join(
      '\n',
    ),
    tests: TESTS,
  },
}

type Length = (typeof LENGTHS)[keyof typeof LENGTHS]

function version(number: number, length: Length, approvedBy: string | null = null) {
  return {
    number,
    sql: length.sql,
    inputs: [{ layer: 'bronze' as const, table: 'sankhya__notas' }],
    hash: String(number).repeat(64),
    tests: length.tests,
    proposedBy: 'Ana Lima',
    proposedAt: '2026-11-25T17:00:00.000Z',
    approvedBy,
    approvedAt: approvedBy === null ? null : '2026-11-25T17:30:00.000Z',
  }
}

/** What the Hub answers of a treatment with these versions, newest first. */
function standing(versions: ReturnType<typeof version>[]): Replies {
  const [newest] = versions
  const active = versions.find((one) => one.approvedBy !== null) ?? null
  const proposal = newest !== undefined && newest.approvedBy === null ? newest : null
  const treatment = {
    id: MODEL_ID,
    name: 'venda',
    description: 'O que conta como venda',
    active,
    proposal,
  }
  const tables = TABLES.tables.map((one) => (one.layer === 'gold' ? { ...one, ...treatment } : one))
  return {
    [`GET ${TREATED}/models/${MODEL_ID}`]: ok(
      getTreatmentModel,
      TreatmentModel.parse({ ...treatment, versions }),
    ),
    [`GET ${TREATED}`]: ok(listTreatedTables, TreatedTables.parse({ ...TABLES, tables })),
  }
}

/** Every point of its height, at its middle, is the element itself: nothing clips or covers it. */
async function inView(one: Locator, said: string) {
  const hidden = await one.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect()
    return [y + 2, y + height / 2, y + height - 2].filter((at) => {
      const hit = document.elementFromPoint(x + width / 2, at)
      return hit === null || !element.contains(hit)
    })
  })
  assert.deepEqual(hidden, [], `${said} não está à vista`)
}

async function refusalInView(dialog: Locator) {
  const notice = dialog.getByRole('alert')
  assert.equal(await notice.textContent({ timeout: 5_000 }), STALE)
  await inView(notice, 'o aviso')
  const see = dialog.getByRole('button', { name: 'Ver como está agora' })
  await inView(see, 'o botão')
  return { notice, see }
}

/** The control at the bottom edge, as one who scrolled just far enough to reach it. */
async function reach(page: Page, control: Locator) {
  await control.waitFor()
  await control.evaluate((one) => one.scrollIntoView({ block: 'end' }))
  await pointAndClick(page, control)
}

// slow: each case opens the built screens in a real browser; jsdom has no pointer and no layout.
for (const viewport of [DESKTOP, PHONE]) {
  for (const [size, length] of Object.entries(LENGTHS)) {
    const bound = version(1, length, 'Ana Lima')
    const waiting = version(2, length)

    async function openCard(replies: Replies) {
      const page = await harness.open(`${PAGE}/proposal`, { viewport, replies })
      await pointAndClick(page, page.getByRole('button', { name: 'Aprovar a v2' }))
      return { page, card: page.getByRole('alertdialog') }
    }

    test(`aprovar ${size} com outra proposta no lugar: o aviso fica à vista, em ${viewport.width}px`, async () => {
      const replies: Replies = {
        ...withTreatments(),
        ...standing([waiting, bound]),
        [`POST ${TREATED}/models/${MODEL_ID}/versions/2/approve`]: failure('WRITE_STALE'),
      }
      const { page, card } = await openCard(replies)
      Object.assign(replies, standing([version(3, length), waiting, bound]))
      await reach(page, card.getByRole('button', { name: 'Aprovar', exact: true }))
      const { notice, see } = await refusalInView(card)
      await pointAndClick(page, see)
      await notice.waitFor({ state: 'detached' })
      await page.getByRole('alertdialog', { name: 'Aprovar venda v3?' }).waitFor()
      await page.close()
    })

    test(`aprovar ${size} o que outra pessoa já aprovou: o aviso fica à vista, em ${viewport.width}px`, async () => {
      const replies: Replies = {
        ...withTreatments(),
        ...standing([waiting, bound]),
        [`POST ${TREATED}/models/${MODEL_ID}/versions/2/approve`]: failure('WRITE_STALE'),
      }
      const { page, card } = await openCard(replies)
      Object.assign(replies, standing([version(2, length, 'Bia'), bound]))
      await reach(page, card.getByRole('button', { name: 'Aprovar', exact: true }))
      const { see } = await refusalInView(card)
      await pointAndClick(page, see)
      await card.waitFor({ state: 'detached' })
      await page.waitForURL((url) => url.pathname === PAGE)
      await page.close()
    })

    test(`propor mudança ${size} depois de outra proposta: o aviso fica à vista, em ${viewport.width}px`, async () => {
      const replies: Replies = {
        ...withTreatments(),
        ...standing([bound]),
        [`POST ${TREATED}/models/${MODEL_ID}/versions`]: failure('WRITE_STALE'),
      }
      const page = await harness.open(PAGE, { viewport, replies })
      await pointAndClick(page, page.getByRole('button', { name: 'Propor mudança' }))
      const form = page.getByRole('dialog', { name: 'Propor mudança' })
      await form.waitFor()
      Object.assign(replies, standing([waiting, bound]))
      await reach(page, form.getByRole('button', { name: 'Salvar' }))
      const { notice, see } = await refusalInView(form)
      await pointAndClick(page, see)
      await notice.waitFor({ state: 'detached' })
      assert.equal(page.seen.filter((one) => one.method === 'POST').length, 1)
      await page.close()
    })
  }
}
