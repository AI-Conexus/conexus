import {
  getLakeTablesOfConnection,
  listLakeCopyRuns,
  listLakeTables,
  TestResult,
  testConnection,
  unlinkConnection,
} from '@conexus/contracts'
import type { Page } from 'playwright-core'
import { failure, ok } from './layout-harness.ts'
import { REFUSAL, workingOf } from './src/features/connectors/utils/test-fixtures.ts'
import { copiedLake } from './src/features/connectors/utils/test-lake-fixtures.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { connectionOf, connectionPage, connectionsPage } from './sweep-connections.ts'
import type { State } from './sweep-kit.ts'
import { waitFor } from './sweep-kit.ts'
import { MEMBER, OWNER } from './sweep-replies.ts'

const NEVER = new Promise<never>(() => undefined)
const PAGE = `/${COMPANY.nickname}/data/sources`
/** The catalog, where a system is linked. */
const CATALOG = `${PAGE}?view=connectors`
const TESTED = '2026-10-29T14:02:00.000Z'
const WORKING = connectionOf({
  state: 'ACTIVE',
  testedAt: TESTED,
  testedBy: { id: 'person-ana', name: 'Ana Lima' },
})
const SECOND = connectionOf({ name: 'Financeiro', state: 'NEEDS_REAUTH', refusedAt: TESTED })
const NEW = connectionOf({ name: 'Matriz' })
const GONE = connectionOf({ name: 'Antiga' })
function pageOf(connection: { id: string }) {
  return `${PAGE}/${connection.id}`
}

async function openUnlink(page: Page) {
  await page.getByRole('button', { name: 'Mais ações' }).click()
  await page.getByRole('menuitem', { name: 'Desligar' }).click()
  await page.getByRole('alertdialog').waitFor()
}

function lakeOf(connection: { id: string }) {
  return `GET /api/companies/${COMPANY.id}/connections/${connection.id}/lake-tables`
}

function testOf(connection: { id: string }) {
  return `POST /api/companies/${COMPANY.id}/connections/${connection.id}/test`
}

/** The list, and each connection's page, which the router preloads when a link takes focus. */
function listOf(mayManage: boolean, connections: ReturnType<typeof connectionOf>[]) {
  return {
    ...connectionsPage(COMPANY.id, mayManage, connections),
    [`GET /api/companies/${COMPANY.id}/lake-tables`]: ok(listLakeTables, []),
    ...Object.assign({}, ...connections.map((one) => connectionPage(COMPANY.id, one))),
  }
}

function owner(connections: ReturnType<typeof connectionOf>[]) {
  return { ...OWNER, ...listOf(true, connections) }
}

/** The connection's page as its owner reads it, the list behind it included. */
function ownerPage(connection: ReturnType<typeof connectionOf>) {
  return {
    ...owner([connection]),
    ...connectionPage(COMPANY.id, connection),
  }
}

/** The owner's page whose Testar answers `answer`, clicked and settled on `sentence`. */
function testedPage(name: string, answer: Record<string, unknown>, sentence: string): State {
  return {
    name,
    path: pageOf(WORKING),
    replies: {
      ...ownerPage(WORKING),
      [testOf(WORKING)]: ok(testConnection, TestResult.parse({ ...answer, connection: WORKING })),
    },
    settle: async (p) => {
      await p.getByRole('button', { name: 'Testar', exact: true }).click()
      await waitFor(p, sentence)
    },
  }
}

// Fontes, the window to link, the page of a connection and its Desligar.
export const INTEGRATIONS_STATES: State[] = [
  {
    name: 'Fontes vazia do dono',
    path: PAGE,
    replies: owner([]),
    // With nothing linked, Fontes shows the systems to link.
    settle: (p) => p.getByRole('searchbox').waitFor(),
  },
  {
    name: 'Fontes com duas ligações do Sankhya',
    path: PAGE,
    replies: owner([WORKING, SECOND, NEW]),
    settle: (p) => waitFor(p, 'Financeiro'),
  },
  {
    name: 'Fontes com a janela de Ligar',
    path: CATALOG,
    replies: owner([]),
    settle: async (p) => {
      await p.getByRole('button', { name: 'Ligar Sankhya' }).click()
      await p.getByRole('dialog', { name: 'Ligar Sankhya' }).waitFor()
      await p.getByLabel('Client ID', { exact: true }).fill('a4f1c09e-77b2-4c1d-9e0a-55d1')
      await p.getByLabel('Client Secret', { exact: true }).fill('segredo-de-exemplo')
      await p.getByLabel('X-Token', { exact: true }).fill('token-de-exemplo')
    },
  },
  {
    name: 'Fontes do membro',
    path: PAGE,
    replies: { ...MEMBER, ...listOf(false, [WORKING]) },
    settle: (p) => waitFor(p, 'Só o dono ou um administrador liga, testa e desliga.'),
  },
  {
    name: 'Página da ligação testada',
    path: pageOf(WORKING),
    replies: ownerPage(WORKING),
    settle: (p) => waitFor(p, 'por Ana Lima'),
  },
  {
    name: 'Página da ligação testando',
    path: pageOf(NEW),
    replies: {
      ...ownerPage(NEW),
      [testOf(NEW)]: { ...ok(testConnection, workingOf(NEW)), hold: NEVER },
    },
    settle: async (p) => {
      await p.getByRole('button', { name: 'Testar', exact: true }).click()
      await waitFor(p, 'Testando a ligação…')
    },
  },
  testedPage(
    'Página da ligação com o Testar funcionando',
    { result: 'WORKING' },
    'Ligado e funcionando.',
  ),
  {
    ...testedPage(
      'Página da ligação com a leitura recusada',
      { result: 'READ_REFUSED', read: { 'pt-BR': 'Empresas', en: 'Companies' }, native: REFUSAL },
      'Sankhya respondeu 403, código SEM_ACESSO: Sem acesso à tela',
    ),
    settle: async (p) => {
      await p.getByRole('button', { name: 'Testar', exact: true }).click()
      await waitFor(p, 'Sankhya respondeu 403, código SEM_ACESSO: Sem acesso à tela')
      await p.getByText('Ver a resposta inteira').first().click()
    },
  },
  testedPage(
    'Página da ligação com o Sankhya pedindo para esperar',
    {
      result: 'BUSY',
      native: { status: 429, code: null, message: null, body: null },
      waitMs: null,
    },
    'O Sankhya pediu para esperar. Tente de novo em alguns minutos.',
  ),
  testedPage(
    'Página da ligação com o Sankhya fora do ar',
    { result: 'UNREACHABLE', native: null },
    'O Sankhya não respondeu. Tente de novo em alguns minutos.',
  ),
  testedPage(
    'Página da ligação com a resposta que o Conexus não entendeu',
    {
      result: 'UNREADABLE',
      native: {
        status: 200,
        code: null,
        message: null,
        body: null,
        reason: {
          kind: 'SHAPE',
          issues: [{ path: 'empresas', expected: 'array', received: 'string' }],
        },
      },
    },
    'Resposta que o Conexus não entendeu',
  ),
  {
    name: 'Página da ligação com as chaves recusadas',
    path: pageOf(SECOND),
    replies: ownerPage(SECOND),
    settle: (p) => waitFor(p, 'As chaves foram recusadas pelo Sankhya.'),
  },
  {
    name: 'Página da ligação do membro',
    path: pageOf(WORKING),
    replies: {
      ...MEMBER,
      ...listOf(false, [WORKING]),
    },
    settle: (p) => waitFor(p, 'Só o dono ou um administrador liga, testa e desliga.'),
  },
  {
    name: 'Página da ligação com o Desligar pedindo confirmação',
    path: pageOf(WORKING),
    replies: {
      ...ownerPage(WORKING),
      [`DELETE /api/companies/${COMPANY.id}/connections/${WORKING.id}`]: {
        status: unlinkConnection.success.status,
      },
    },
    settle: async (p) => {
      await openUnlink(p)
      // Anchored at the end: the waiting sentence starts with the same words.
      await waitFor(p, /que guardou\.$/)
    },
  },
  {
    name: 'Página da ligação com o Desligar avisando das tabelas do lago',
    path: pageOf(WORKING),
    replies: {
      ...ownerPage(WORKING),
      [lakeOf(WORKING)]: ok(getLakeTablesOfConnection, copiedLake(['TGFCAB'])),
    },
    settle: async (p) => {
      await openUnlink(p)
      await waitFor(p, 'copiadas e tratadas')
    },
  },
  {
    name: 'Página da ligação com o Desligar vendo se há tabelas no lago',
    path: pageOf(WORKING),
    replies: {
      ...ownerPage(WORKING),
      [lakeOf(WORKING)]: { ...ok(getLakeTablesOfConnection, copiedLake(['TGFCAB'])), hold: NEVER },
    },
    settle: async (p) => {
      await openUnlink(p)
      await waitFor(p, 'Vendo se esta ligação tem tabelas no lake…')
    },
  },
  {
    name: 'Página de uma ligação desligada',
    path: pageOf(GONE),
    replies: {
      ...owner([]),
      [`GET /api/companies/${COMPANY.id}/connections/${GONE.id}/lake-copy/runs`]: ok(
        listLakeCopyRuns,
        [],
      ),
      [`GET /api/companies/${COMPANY.id}/connections/${GONE.id}`]: failure('CONNECTION_NOT_FOUND'),
    },
    settle: (p) => waitFor(p, 'Essa integração foi desligada.'),
  },
]
