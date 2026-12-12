import {
  AppTables,
  LakeTableId,
  LakeTableName,
  ProjectSummary,
  TreatedTables,
} from '@conexus/hub-api'
import { screen, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { connection, lakeRun, lakeTable, openData } from '../test-hub.tsx'

const server = hubServer()
const HOME = `/${COMPANY.nickname}/data`

function open(
  role = 'owner',
  held: Parameters<typeof openData>[1] = {},
  projects?: Parameters<typeof openData>[4],
) {
  return openData(server, held, HOME, role, projects)
}

const CRM = ProjectSummary.parse({
  id: 'c'.repeat(32),
  name: 'CRM',
  addressName: 'crm',
  createdAt: '2026-10-17T12:00:00.000Z',
  appVersion: 3,
  publishedVersion: 3,
})

function treatedTable(layer: 'silver' | 'gold', id: string, lastRun: unknown, lastBuiltAt = null) {
  return {
    layer,
    id: LakeTableId.parse(id),
    name: LakeTableName.parse(`sankhya__t${id.slice(0, 1)}`),
    label: { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' },
    connectionId: connection().id,
    description: { 'pt-BR': 'Notas tratadas', en: 'Treated invoices' },
    columns: [],
    readBy: [],
    lastRun,
    tests: [],
    lastBuiltAt,
    ...(layer === 'gold' ? { proposal: null, versions: [] } : {}),
  }
}
const AT = '2026-11-02T13:02:14.000Z'
const BUILT = { status: 'BUILT', rows: 118402, at: AT }
const OTHER_ID = '33333333-3333-4333-8333-333333333333'
const ID_ONE = '44444444-4444-4444-8444-444444444444'

function treatedOf(...tables: object[]) {
  return TreatedTables.parse({ lake: 'CURRENT', lastRun: null, tables })
}

async function page() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

function card(name: string) {
  return within(screen.getByRole('heading', { name }).closest('a') as HTMLElement)
}

test('Dados abre a Visão geral e agrupa apenas os lugares já existentes', async () => {
  open()
  const navigation = await screen.findByRole('navigation', { name: 'Dados' })
  expect(within(navigation).getByRole('link', { name: 'Visão geral' })).toBeTruthy()
  expect(within(navigation).getByRole('group', { name: 'Explorar' })).toBeTruthy()
  expect(within(navigation).getByRole('link', { name: 'Catálogo' })).toBeTruthy()
  expect(within(navigation).queryByRole('link', { name: 'Consultas' })).toBeNull()
  expect(within(navigation).queryByRole('link', { name: 'Tratamentos' })).toBeNull()
  expect(
    within(navigation).queryByRole('link', {
      name: /Fontes|Execuções|Conhecimento|Linhagem|Registro de leituras|Permissões/,
    }),
  ).toBeNull()
  expect(
    within(navigation).getByRole('link', { name: 'Visão geral' }).getAttribute('aria-current'),
  ).toBe('page')
})

test('Visão geral mostra o estado e a contagem das três camadas', async () => {
  open('owner', {
    tables: [lakeTable()],
    treated: treatedOf(treatedTable('silver', ID_ONE, BUILT)),
  })
  const main = await page()
  expect(await main.findByRole('heading', { name: 'Visão geral' })).toBeTruthy()
  expect(await main.findByRole('heading', { name: 'Bronze' })).toBeTruthy()
  expect(await main.findByRole('heading', { name: 'Prata' })).toBeTruthy()
  expect(await main.findByRole('heading', { name: 'Ouro' })).toBeTruthy()
  expect(await main.findByRole('link', { name: 'Abrir o Catálogo' })).toBeTruthy()
  expect(main.getAllByText('1 tabela')).toHaveLength(2)
  expect(main.getAllByText('Todas em dia')).toHaveLength(2)
  expect(main.getAllByText(/Escrita às/)).toHaveLength(2)
})

test('uma cópia caída aparece em Precisa de você e leva a Religar', async () => {
  open('owner', {
    tables: [
      lakeTable({
        lastRun: lakeRun({
          outcome: 'ERROR',
          code: 'COPY_SOURCE_UNREACHABLE',
          failedTable: 'sankhya__notas',
          system: null,
        }),
      }),
    ],
  })
  const main = await page()
  const attention = within(await main.findByRole('region', { name: 'Precisa de você' }))
  expect(attention.getByText('bronze.sankhya__notas')).toBeTruthy()
  expect(attention.getByRole('link', { name: 'Religar' }).getAttribute('href')).toBe(
    `/${COMPANY.nickname}/integrations/matriz`,
  )
})

test('quem não lê tabelas vê a frase de hoje e nenhum cartão com contagem', async () => {
  open('member', { tables: [] })
  const main = await page()
  expect(
    await main.findByText(
      'Seu papel ainda não lê nenhuma tabela. Peça a quem administra a empresa.',
    ),
  ).toBeTruthy()
  expect(main.queryByRole('heading', { name: 'Bronze' })).toBeNull()
  expect(main.queryByText(/\d+ tabelas?/)).toBeNull()
})

const BRONZE_STATES: readonly [string, Record<string, unknown>, RegExp][] = [
  [
    'ERROR',
    { outcome: 'ERROR', code: 'COPY_SOURCE_UNREACHABLE', failedTable: null, system: null },
    /^1 caiu às /,
  ],
  ['INTERRUPTED', { outcome: 'INTERRUPTED', stoppedBy: null }, /^1 paradas$/],
  ['RUNNING', { outcome: 'RUNNING', stopping: false }, /^Copiando agora$/],
]

for (const [name, run, text] of BRONZE_STATES) {
  test(`o estado da camada: uma tabela ${name} entre duas em dia põe a camada no estado dela`, async () => {
    open('owner', {
      tables: [
        lakeTable(),
        lakeTable({ id: OTHER_ID, name: 'sankhya__itens', lastRun: lakeRun(run) }),
      ],
    })
    await screen.findByRole('heading', { name: 'Bronze' })
    expect(card('Bronze').getByText(text)).toBeTruthy()
    expect(card('Bronze').queryByText('Todas em dia')).toBeNull()
  })
}

test('o estado da camada: uma camada sem rodada diz Ainda sem cópia', async () => {
  open('owner', { tables: [lakeTable({ lastRun: null })] })
  await screen.findByRole('heading', { name: 'Bronze' })
  expect(card('Bronze').getByText('Ainda sem cópia')).toBeTruthy()
})

const TREATED_STATES: readonly [string, Record<string, unknown>, RegExp][] = [
  ['FAILED', { status: 'FAILED', failure: 'x', line: null, at: AT }, /^1 caiu às /],
  ['HELD', { status: 'HELD', tests: [], at: AT }, /^1 retidas$/],
  ['SKIPPED', { status: 'SKIPPED', at: AT }, /^1 não rodaram$/],
]

for (const [name, run, text] of TREATED_STATES) {
  test(`o estado da camada: uma tabela ${name} da Prata entre duas em dia põe a camada no estado dela`, async () => {
    open('owner', {
      treated: treatedOf(
        treatedTable('silver', ID_ONE, BUILT),
        treatedTable('silver', OTHER_ID, run),
      ),
    })
    await screen.findByRole('heading', { name: 'Prata' })
    expect(card('Prata').getByText(text)).toBeTruthy()
    expect(card('Prata').queryByText('Todas em dia')).toBeNull()
  })
}

test('o estado da camada: a pior tabela decide, a que caiu antes da retida', async () => {
  open('owner', {
    treated: treatedOf(
      treatedTable('silver', ID_ONE, { status: 'HELD', tests: [], at: AT }),
      treatedTable('silver', OTHER_ID, { status: 'FAILED', failure: 'x', line: null, at: AT }),
    ),
  })
  await screen.findByRole('heading', { name: 'Prata' })
  expect(card('Prata').getByText(/^1 caiu às /)).toBeTruthy()
})

test('Apps: o dono vê o cartão com as tabelas e os apps, e quem não lê os dados de app vê três cartões', async () => {
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/projects/:projectId/tables`, () =>
      HttpResponse.json(
        AppTables.parse({
          kind: 'TABLES',
          tables: [{ name: 'clientes', rows: { kind: 'EXACT', rows: 12 } }],
        }),
      ),
    ),
  )
  open('owner', { tables: [lakeTable()] }, [CRM])
  expect(await screen.findByText('1 tabela em 1 app')).toBeTruthy()
})

test('Apps: a leitura de um app que falha fica só no cartão Apps, com Tentar de novo', async () => {
  server.use(
    http.get(
      `*/api/companies/${COMPANY.id}/projects/:projectId/tables`,
      () => new HttpResponse(null, { status: 500 }),
    ),
  )
  open('owner', { tables: [lakeTable()] }, [CRM])
  const main = await page()
  expect(await main.findByText('Não deu para ler os dados dos apps agora.')).toBeTruthy()
  expect(main.getByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
  expect(main.getByRole('heading', { name: 'Bronze' })).toBeTruthy()
})

test('Apps: quem não lê os dados de app vê só três cartões', async () => {
  open('member', { tables: [lakeTable()] }, [CRM])
  await screen.findByRole('heading', { name: 'Bronze' })
  expect(screen.queryByText(/em 1 app/)).toBeNull()
  expect(screen.queryByRole('heading', { name: 'Apps' })).toBeNull()
})

test('Precisa de você some quando nada espera', async () => {
  open('owner', { tables: [lakeTable()] })
  await screen.findByRole('heading', { name: 'Bronze' })
  expect(screen.queryByRole('region', { name: 'Precisa de você' })).toBeNull()
})

test('a faixa dos sistemas conta os sistemas e os em dia e leva às Integrações', async () => {
  open('owner', {
    tables: [lakeTable({ lastRun: lakeRun({ endedAt: new Date().toISOString() }) })],
  })
  const strip = await screen.findByRole('link', { name: /sistemas? ·/ })
  expect(strip.textContent).toContain('1 sistema · 1 em dia')
  expect(strip.getAttribute('href')).toBe(`/${COMPANY.nickname}/integrations`)
})
