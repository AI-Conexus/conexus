import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  getCompany,
  getLakeTablesOfConnection,
  listDataGrants,
  listLakeTables,
  listTreatedTables,
} from '@conexus/hub-api'
import type { Replies } from './layout-harness.ts'
import { createHarness, DESKTOP, ok, sessionReply } from './layout-harness.ts'
import { copiedLake } from './src/hub/connectors/utils/lake-fixtures.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { mayOf } from './src/platform/test-may.ts'
import { connectionOf, connectionPage, connectionsPage } from './sweep-connections.ts'
import { central, OWNER, projectsPage } from './sweep-replies.ts'

// The built screens in a real browser, in the language the browser asks for.
const SIGNED_OUT: Replies = {
  'GET /api/auth/get-session': sessionReply(undefined),
}

const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

for (const { locale, lang, ended, missing, back } of [
  {
    locale: 'pt-BR',
    lang: 'pt-BR',
    ended: 'Sua sessão terminou. Entre de novo para continuar.',
    missing: 'Não encontramos o que você procurou.',
    back: 'Entrar',
  },
  {
    locale: 'en-US',
    lang: 'en',
    ended: 'Your session ended. Sign in again to continue.',
    missing: "We didn't find what you were looking for.",
    back: 'Sign in',
  },
]) {
  test(`com o navegador em ${locale}, a entrada e a página que não existe falam ${lang}`, async () => {
    const page = await harness.open('/login?reason=session-ended', {
      viewport: DESKTOP,
      replies: SIGNED_OUT,
      locale,
    })
    await page.getByText(ended).waitFor()
    assert.equal(await page.locator('html').getAttribute('lang'), lang)
    await page.close()

    const lost = await harness.open('/nada-aqui', {
      viewport: DESKTOP,
      replies: SIGNED_OUT,
      locale,
    })
    await lost.getByRole('heading', { name: missing }).waitFor()
    await lost.getByRole('link', { name: back }).waitFor()
    await lost.close()
  })
}

// The company before its owner chooses the nickname, so its pages lead to step 1 of the first entry.
const FIRST_ENTRY: Replies = {
  ...OWNER,
  [`GET /api/companies/${COMPANY.id}`]: ok(getCompany, {
    company: { ...COMPANY, nickname: null },
    role: 'owner',
    mayInviteAs: ['owner'],
    may: mayOf('owner'),
  }),
}

for (const { area, path, replies, heading, button } of [
  {
    area: 'a entrada',
    path: '/login',
    replies: SIGNED_OUT,
    heading: 'Sign in to Conexus',
    button: 'Sign in',
  },
  {
    area: 'as Configurações',
    path: `/companies/${COMPANY.id}/settings/people`,
    replies: OWNER,
    heading: 'People and invitations',
    button: 'Send invitation',
  },
  {
    area: 'a primeira entrada',
    path: `/companies/${COMPANY.id}/welcome/company`,
    replies: FIRST_ENTRY,
    heading: 'Your company',
    button: 'Save and continue',
  },
  {
    area: 'a Central',
    path: '/operations/clients/new',
    replies: central('NONE'),
    heading: 'Register client',
    button: 'Register client',
  },
  {
    area: 'os Projetos',
    path: `/companies/${COMPANY.id}/projects`,
    replies: { ...OWNER, ...projectsPage(COMPANY.id, { empty: true }) },
    heading: 'All projects',
    button: 'New project',
  },
]) {
  test(`em inglês, ${area}: o título e o botão`, async () => {
    const page = await harness.open(path, { viewport: DESKTOP, replies, locale: 'en-US' })
    await page.getByRole('heading', { name: heading }).first().waitFor()
    await page.getByRole('button', { name: button }).first().waitFor()
    await page.close()
  })
}

// A connection whose kit says its names in both languages: what the screen reads is the English one.
const LINKED = connectionOf({ name: 'Matriz' })
const LINKED_HUB: Replies = {
  ...OWNER,
  ...connectionsPage(COMPANY.id, true, [LINKED]),
  ...connectionPage(COMPANY.id, LINKED),
  [`GET /api/companies/${COMPANY.id}/connections/${LINKED.id}/lake-tables`]: ok(
    getLakeTablesOfConnection,
    copiedLake(['TGFCAB']),
  ),
}

test('em inglês, Integrações: o título, o botão e o nome que o conector declara', async () => {
  const page = await harness.open(`/companies/${COMPANY.id}/integrations`, {
    viewport: DESKTOP,
    replies: LINKED_HUB,
    locale: 'en-US',
  })
  await page.getByRole('heading', { name: 'Integrations' }).waitFor()
  await page.getByRole('button', { name: 'Connect Sankhya' }).waitFor()
  await page.getByText('Business system').first().waitFor()
  await page.close()
})

test('em inglês, uma ligação: o título, o botão e o nome de uma tabela que ela lê', async () => {
  const page = await harness.open(`/companies/${COMPANY.id}/integrations/${LINKED.id}`, {
    viewport: DESKTOP,
    replies: LINKED_HUB,
    locale: 'en-US',
  })
  await page.getByRole('heading', { name: 'The connection' }).waitFor()
  await page.getByRole('button', { name: 'Test', exact: true }).waitFor()
  await page.getByRole('tab', { name: 'Tables' }).click()
  await page.getByText('Invoices and orders').first().waitFor()
  await page.close()
})

test('em inglês, Acessos: o título, o botão e o nome de uma ferramenta do conector', async () => {
  const page = await harness.open(`/companies/${COMPANY.id}/settings/access`, {
    viewport: DESKTOP,
    replies: {
      ...LINKED_HUB,
      [`GET /api/companies/${COMPANY.id}/data-grants`]: ok(listDataGrants, {
        targets: [
          {
            to: { kind: 'COMPANY' },
            connections: [
              { connectionId: LINKED.id, access: { kind: 'TOOLS', operations: ['pedidos'] } },
            ],
            lake: { bronze: { kind: 'NONE' }, silver: { kind: 'NONE' }, gold: { kind: 'NONE' } },
          },
        ],
        apps: [],
      }),
      [`GET /api/companies/${COMPANY.id}/lake-tables`]: ok(listLakeTables, []),
      [`GET /api/companies/${COMPANY.id}/data/treated`]: ok(listTreatedTables, {
        lake: 'CURRENT',
        lastRun: null,
        tables: [],
      }),
    },
    locale: 'en-US',
  })
  await page.getByRole('heading', { name: 'Access' }).first().waitFor()
  await page.getByRole('combobox', { name: 'Group or person' }).click()
  await page.getByRole('option', { name: 'Whole company' }).click()
  await page.getByRole('button', { name: 'Save the access to Matriz' }).waitFor()
  await page.getByRole('checkbox', { name: 'Orders' }).waitFor()
  await page.close()
})
