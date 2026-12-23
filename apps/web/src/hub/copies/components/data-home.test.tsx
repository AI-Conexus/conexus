import type { DataRun } from '@conexus/hub-api'
import { TreatedTables } from '@conexus/hub-api'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test, vi } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { dayOfRuns, FELL, ran, treated } from '../../runs/test-runs.ts'
import { venda, version } from '../../treatment/test-hub.tsx'
import { lakeRun, lakeTable, openData, treatedTable } from '../test-hub.tsx'

const server = hubServer()
const HOME = `/${COMPANY.nickname}/data`

function open(
  role = 'owner',
  held: Parameters<typeof openData>[1] = {},
  projects?: Parameters<typeof openData>[4],
) {
  return openData(server, held, HOME, role, projects)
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
  return within(screen.getByRole('link', { name: new RegExp(`^${name}\\b`) }))
}

const ARCHIVE = { id: 'a'.repeat(32), name: 'Arquivo' }
function counted(project: typeof ARCHIVE, count: number) {
  return { project, tables: { kind: 'COUNTED', count } } as const
}
const APPS = [
  counted(ARCHIVE, 2),
  counted({ id: 'b'.repeat(32), name: 'Pedidos' }, 3),
  counted({ id: 'c'.repeat(32), name: 'Vazio' }, 0),
]

test('o cartão Apps não aparece nem pergunta sem viewAppData', async () => {
  const appTables = vi.fn(() => ({ apps: APPS }))
  open('member', { tables: [lakeTable()], appTables })
  const main = await page()
  await waitFor(() =>
    expect(main.getAllByRole('link', { name: /^(Bronze|Prata|Ouro)\b/ })).toHaveLength(3),
  )
  expect(main.queryByRole('link', { name: /^Apps\b/ })).toBeNull()
  expect(appTables).not.toHaveBeenCalled()
})

test('o cartão Apps nomeia o projeto indisponível, tenta de novo e mantém as outras camadas', async () => {
  let unavailable = true
  open('owner', {
    tables: [lakeTable()],
    appTables: () => ({
      apps: unavailable
        ? [{ project: ARCHIVE, tables: { kind: 'UNAVAILABLE' } }, ...APPS.slice(1)]
        : APPS,
    }),
  })
  const main = await page()
  expect(await main.findByText('Arquivo: O banco do app não respondeu.')).toBeTruthy()
  for (const name of ['Bronze', 'Prata', 'Ouro']) {
    expect(await main.findByRole('heading', { name })).toBeTruthy()
  }
  unavailable = false
  fireEvent.click(main.getByRole('button', { name: 'Tentar de novo' }))
  const apps = await main.findByRole('link', { name: /^Apps\b/ })
  expect(apps.getAttribute('href')).toBe(`${HOME}/catalog?layer=apps`)
  expect(within(apps).getByText('5 tabelas em 2 apps')).toBeTruthy()
  expect(within(apps).queryByText(/em dia|Escrita às/)).toBeNull()
  expect(main.getAllByRole('heading', { level: 3 })).toHaveLength(4)
})

function hoursAgo(hours: number) {
  return new Date(Date.now() - hours * 3_600_000).toISOString()
}

test('o painel em blocos: Dados abre a Visão geral, atual, com os lugares de hoje como links e os planejados sem endereço', async () => {
  open()
  const navigation = await screen.findByRole('navigation', { name: 'Dados' })
  function place(name: string) {
    return within(navigation).getByRole('link', { name })
  }
  expect(place('Visão geral').getAttribute('aria-current')).toBe('page')
  for (const group of ['Trazer', 'Explorar', 'Transformar', 'Governar']) {
    expect(within(navigation).getByRole('group', { name: group })).toBeTruthy()
  }
  for (const name of [
    'Execuções',
    'Catálogo',
    'Consultas',
    'Tratamentos',
    'Registro de leituras',
    'Permissões',
  ]) {
    expect(place(name).hasAttribute('href'), name).toBe(true)
  }
  for (const name of ['Fontes', 'Conhecimento', 'Linhagem']) {
    expect(place(name).hasAttribute('href'), name).toBe(false)
  }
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

test('o cartão de cada camada leva o nome e a frase da camada, e o esquema em SQL', async () => {
  open('owner', { tables: [lakeTable()] })
  await screen.findByRole('heading', { name: 'Bronze' })
  expect(
    card('Bronze').getByText('O dado como chegou de cada sistema, uma linha por registro.'),
  ).toBeTruthy()
  expect(card('Bronze').getByText('bronze')).toBeTruthy()
  expect(card('Ouro').getByText('gold')).toBeTruthy()
})

test('uma camada com tabela caída ainda mostra a hora da última escrita', async () => {
  open('owner', {
    tables: [
      lakeTable({ lastRun: lakeRun({ endedAt: AT }) }),
      lakeTable({
        id: OTHER_ID,
        name: 'sankhya__itens',
        lastRun: lakeRun({
          outcome: 'ERROR',
          code: 'COPY_SOURCE_UNREACHABLE',
          failedTable: null,
          system: null,
        }),
      }),
    ],
  })
  await screen.findByRole('heading', { name: 'Bronze' })
  expect(card('Bronze').getByText(/^1 caiu às /)).toBeTruthy()
  expect(card('Bronze').getByText(/^Escrita às /)).toBeTruthy()
})

test('uma proposta de Ouro espera aprovação em Precisa de você, com a versão e quem propôs', async () => {
  open('owner', {
    treated: treatedOf(venda({ proposal: version({ number: 2, proposedBy: 'Ana' }) })),
  })
  const main = await page()
  const attention = within(await main.findByRole('region', { name: 'Precisa de você' }))
  expect(attention.getByText('Espera aprovação')).toBeTruthy()
  expect(attention.getByText(/Proposta: v2.* · por Ana/)).toBeTruthy()
  const link = attention.getByRole('link', { name: /Ver proposta/ })
  expect(link.getAttribute('href')).toBe(`/${COMPANY.nickname}/data/treatments/venda`)
})

test('sem nenhum sistema ligado a Visão geral manda ligar um, e não conta camadas nem sistemas', async () => {
  open('owner', { connections: [], tables: [] })
  const main = await page()
  expect(await main.findByText('Nenhum sistema ligado ainda')).toBeTruthy()
  expect(main.getByRole('link', { name: 'Ligar um sistema' })).toBeTruthy()
  expect(main.queryByRole('heading', { name: 'Bronze' })).toBeNull()
  expect(main.queryByText(/\d+ em dia/)).toBeNull()
})

test('com um sistema ligado e nenhuma tabela copiada a Visão geral mostra as camadas e a faixa, não o ligar', async () => {
  open('owner', { tables: [] })
  const main = await page()
  expect(await main.findByRole('heading', { name: 'Bronze' })).toBeTruthy()
  expect(main.getByRole('heading', { name: 'Prata' })).toBeTruthy()
  expect(main.getByRole('heading', { name: 'Ouro' })).toBeTruthy()
  expect(card('Bronze').getByText('Ainda sem cópia')).toBeTruthy()
  expect((await main.findByRole('link', { name: /sistemas? ·/ })).textContent).toContain(
    '1 sistema · 0 em dia',
  )
  expect(main.queryByText('Nenhum sistema ligado ainda')).toBeNull()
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
  expect((await attention.findByRole('link', { name: 'Religar' })).getAttribute('href')).toBe(
    `/${COMPANY.nickname}/integrations/matriz`,
  )
})

const BRONZE_STATES: readonly [string, Record<string, unknown>, RegExp][] = [
  [
    'ERROR',
    { outcome: 'ERROR', code: 'COPY_SOURCE_UNREACHABLE', failedTable: null, system: null },
    /^1 caiu às /,
  ],
  ['INTERRUPTED', { outcome: 'INTERRUPTED', stoppedBy: null }, /^1 parada$/],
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
  ['HELD', { status: 'HELD', tests: [], at: AT }, /^1 retida$/],
  ['SKIPPED', { status: 'SKIPPED', at: AT }, /^1 não rodou$/],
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

test('Precisa de você some quando nada espera', async () => {
  open('owner', { tables: [lakeTable()] })
  await screen.findByRole('heading', { name: 'Bronze' })
  expect(screen.queryByRole('region', { name: 'Precisa de você' })).toBeNull()
})

test('a faixa dos sistemas não diz zero em dia quando a leitura das cópias falhou', async () => {
  open('owner', { lakeAnswer: () => HttpResponse.json({}, { status: 500 }) })
  expect(await screen.findAllByText(/Não deu para ler o catálogo agora/)).not.toHaveLength(0)
  expect(screen.queryByText(/\d+ em dia/)).toBeNull()
  expect(screen.queryByRole('link', { name: /sistemas? ·/ })).toBeNull()
})

test('um sistema só está em dia se a cópia boa tem menos de 24 horas', async () => {
  open('owner', { tables: [lakeTable({ lastRun: lakeRun({ endedAt: hoursAgo(25) }) })] })
  const strip = await screen.findByRole('link', { name: /sistemas? ·/ })
  expect(strip.textContent).toContain('1 sistema · 0 em dia')
})

test('a faixa dos sistemas conta os sistemas e os em dia e leva às Integrações', async () => {
  open('owner', {
    tables: [lakeTable({ lastRun: lakeRun({ endedAt: new Date().toISOString() }) })],
  })
  const strip = await screen.findByRole('link', { name: /sistemas? ·/ })
  expect(strip.textContent).toContain('1 sistema · 1 em dia')
  expect(strip.getAttribute('href')).toBe(`/${COMPANY.nickname}/integrations`)
})

function today(...runs: DataRun[]) {
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/data-runs`, () => HttpResponse.json(dayOfRuns(runs))),
  )
}

test('execuções hoje: a Visão geral conta as de hoje, diz quantas falharam e leva a Execuções', async () => {
  today(ran(), ran(), treated())
  open()
  const main = await page()
  const line = await main.findByRole('link', { name: /execuções hoje/ })
  expect(line.textContent).toContain('3 execuções hoje·nenhuma falhou')
  expect(line.getAttribute('href')).toBe(`${HOME}/runs`)
})

test('execuções hoje: com falha, a linha diz quantas falharam', async () => {
  today(ran(), ran(FELL))
  open()
  const main = await page()
  const line = await main.findByRole('link', { name: /execuções hoje/ })
  expect(line.textContent).toContain('2 execuções hoje·1 falhou')
})

test('o sinal de Execuções: o item diz "<n> falhou" só quando hoje falhou', async () => {
  today(ran(), ran(FELL))
  open()
  const panel = within(await screen.findByRole('navigation', { name: 'Dados' }))
  expect(await panel.findByRole('link', { name: /Execuções.*1 falhou/ })).toBeTruthy()
  cleanup()

  today(ran())
  open()
  await (await page()).findByRole('link', { name: /execu(ção|ções) hoje/ })
  expect(screen.queryByText(/\d+ falhou/)).toBeNull()
})
