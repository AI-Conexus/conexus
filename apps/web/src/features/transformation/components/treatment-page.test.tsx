import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../lib/test-hub.tsx'
import {
  bound,
  built,
  failed,
  LIST,
  listOf,
  MODEL_ID,
  modelOf,
  openTreatment,
  venda,
  version,
} from '../test-hub.tsx'
import { endOf, match, versionView } from '../test-tests.ts'

// O tratamento (#2193, critério 21): as abas SQL, Origem e linhagem e Execuções no endereço, o
// cartão Versões ao lado, a faixa da proposta e Rodar agora para quem aprova.
const server = hubServer()
const PAGE = `${LIST}/treatments/venda`
const ACTIVE = bound({ sql: 'select nunota\nfrom bronze.sankhya__notas' })
const PROPOSAL = version({
  number: 2,
  hash: 'c'.repeat(64),
  sql: 'select nunota, vlrnota\nfrom bronze.sankhya__notas',
  proposedBy: 'Bia',
})

function held(fields: { path?: string; may?: { approveTreatment: boolean } } = {}) {
  return {
    path: fields.path ?? PAGE,
    ...(fields.may === undefined ? {} : { may: fields.may }),
    view: {
      list: listOf({ tables: [venda({ active: ACTIVE, proposal: PROPOSAL, lastRun: built() })] }),
      models: { [MODEL_ID]: modelOf({ versions: [PROPOSAL, ACTIVE] }) },
    },
    treatedRunsLayer: 'gold' as const,
    treatedRuns: [
      {
        run: '55555555-5555-4555-8555-555555555555',
        startedAt: '2026-11-26T17:00:00.000Z',
        result: { status: 'BUILT', rows: 10, at: '2026-11-26T17:02:14.000Z' },
      },
    ],
  }
}

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

test('o tratamento abre no SQL da versão ativa, com os testes, o que gera e lê, e as versões ao lado', async () => {
  openTreatment(server, held())
  const page = await main()

  expect(await page.findByRole('heading', { level: 1, name: 'venda' })).toBeTruthy()
  const generates = page.getByText(
    (_, node) =>
      node?.tagName === 'P' && node.textContent === 'Gera gold.venda · lê bronze.sankhya__notas',
  )
  const table = within(generates).getByRole('link', { name: 'gold.venda' })
  expect(table.getAttribute('href')).toBe(`${LIST}/gold/venda`)
  expect(page.getByRole('tab', { name: 'SQL', selected: true })).toBeTruthy()
  expect(page.getByText('venda.sql · v1, ativa')).toBeTruthy()
  const sql = within(page.getByRole('region', { name: 'SQL da versão ativa' }))
  expect(sql.getByText('select nunota')).toBeTruthy()
  expect(page.getByRole('heading', { name: 'Testes' })).toBeTruthy()

  const versions = within(page.getByRole('region', { name: 'Versões' }))
  const [waiting, active] = versions.getAllByRole('listitem')
  expect(waiting?.textContent).toMatch(/^v2PropostaBia · \d{2}\/\d{2} \d{2}:\d{2}$/)
  expect(active?.textContent).toMatch(
    /^v1AtivaAna Lima · \d{2}\/\d{2} \d{2}:\d{2}Aprovada por Ana Lima em \d{2}\/\d{2} \d{2}:\d{2}$/,
  )
  expect(active?.getAttribute('aria-current')).toBe('true')
})

// Founder, 2026-12-16 ("16: A"): the active version shows who approved it and when.
test('a versão ativa diz quem a aprovou e quando; a proposta, não', async () => {
  const active = bound({
    proposedBy: 'Bia',
    approvedBy: 'Caio',
    approvedAt: '2026-11-25T17:30:00.000Z',
  })
  openTreatment(server, {
    path: PAGE,
    view: {
      list: listOf({ tables: [venda({ active, proposal: PROPOSAL, lastRun: built() })] }),
      models: { [MODEL_ID]: modelOf({ versions: [PROPOSAL, active] }) },
    },
  })
  const page = await main()
  const versions = within(await page.findByRole('region', { name: 'Versões' }))
  const [waiting, shown] = versions.getAllByRole('listitem')
  expect(shown?.textContent).toBe('v1AtivaBia · 25/11 14:00Aprovada por Caio em 25/11 14:30')
  expect(waiting?.textContent).not.toContain('Aprovada')
})

test('o alto do tratamento é o da captura: o caminho de Tratamentos, o nome, o que gera e as duas ações', async () => {
  openTreatment(server, held())
  const page = await main()
  await page.findByRole('heading', { level: 1, name: 'venda' })

  const path = within(page.getByRole('navigation', { name: 'breadcrumb' }))
  expect(path.getAllByRole('link').map((link) => link.textContent)).toEqual(['Tratamentos'])
  const actions = page
    .getAllByRole('button')
    .concat(page.getAllByRole('link'))
    .filter((one) => one.closest('[data-slot="page-header-actions"]') !== null)
    .map((one) => one.textContent)
  expect(actions).toEqual(['Propor mudança', 'Rodar agora'])
  expect(page.queryByText('O que conta como venda')).toBeNull()
  expect(page.queryByRole('link', { name: 'Acessos' })).toBeNull()
  expect(page.queryByRole('button', { name: 'Mover' })).toBeNull()
})

test('cada aba é um valor do endereço: Execuções mostra as rodadas com início e duração', async () => {
  const { history } = openTreatment(server, held())
  const page = await main()

  fireEvent.click(await page.findByRole('tab', { name: 'Execuções' }))

  await waitFor(() => expect(history.location.search).toContain('tab=runs'))
  const runs = within(await page.findByRole('region', { name: 'Execuções' }))
  // The tab names them: the list draws no title of its own under "Execuções".
  expect(page.queryByRole('heading', { name: 'Execuções' })).toBeNull()
  expect(await runs.findByText(/2 min 14 s/)).toBeTruthy()
  // Runs of different days must tell their day apart, as Bronze's do.
  expect(runs.getAllByText(/^\d{2}\/\d{2} (14:00|17:00)$/).length).toBeGreaterThan(0)
})

test('o endereço com a aba Origem e linhagem abre nela: de onde vem e quem lê', async () => {
  openTreatment(server, held({ path: `${PAGE}?tab=lineage` }))
  const page = await main()

  expect(await page.findByRole('tab', { name: 'Origem e linhagem', selected: true })).toBeTruthy()
  const from = within(page.getByRole('region', { name: 'De onde vem' }))
  expect(from.getByText('Bronze › sankhya__notas')).toBeTruthy()
  expect(page.getByRole('region', { name: 'Quem lê' })).toBeTruthy()
  expect(page.queryByRole('region', { name: 'SQL da versão ativa' })).toBeNull()
})

test('a faixa da proposta abre a página dela; o tratamento não tem Aprovar', async () => {
  openTreatment(server, held())
  const page = await main()

  const band = await page.findByRole('link', { name: /Espera aprovação/ })
  expect(band.textContent).toContain('v2 · proposta por Bia')
  expect(band.getAttribute('href')).toBe(`${PAGE}/proposal`)
  expect(page.queryByRole('button', { name: /Aprovar|Ligar/ })).toBeNull()
})

test('quem aprova tem Rodar agora no cabeçalho', async () => {
  openTreatment(server, held())
  const owner = await main()
  expect(await owner.findByRole('button', { name: 'Rodar agora' })).toBeTruthy()
})

test('quem só propõe vê Propor mudança e a faixa, sem Rodar agora', async () => {
  openTreatment(server, held({ may: { approveTreatment: false } }))
  const page = await main()
  expect(await page.findByRole('button', { name: 'Propor mudança' })).toBeTruthy()
  expect(page.getByRole('link', { name: /Espera aprovação/ })).toBeTruthy()
  expect(page.queryByRole('button', { name: 'Rodar agora' })).toBeNull()
})

test('um nome que nenhum tratamento tem dá não encontrado, no caminho de Tratamentos', async () => {
  openTreatment(server, held({ path: `${LIST}/treatments/nada` }))
  const page = await main()
  expect(await page.findByRole('heading', { name: /Não encontramos/ })).toBeTruthy()
  // The page's own path, not the router's 404: the treatments' list was read and has no "nada".
  expect(page.getByRole('link', { name: 'Tratamentos' })).toBeTruthy()
  expect(page.queryByRole('button', { name: 'Propor mudança' })).toBeNull()
})

function lastRunOf(table: Record<string, unknown>) {
  return {
    path: PAGE,
    view: {
      list: listOf({ tables: [venda({ active: ACTIVE, ...table })] }),
      models: { [MODEL_ID]: modelOf({ versions: [ACTIVE] }) },
    },
  }
}

// Founder, 2026-12-16 ("17: A"): the treatment page shows the failure or hold notice the table page shows.
test('o tratamento cuja última rodada caiu mostra o aviso da falha, como a página da tabela', async () => {
  openTreatment(server, lastRunOf({ lastRun: failed('TREAT_ENGINE_FAILED') }))
  const page = await main()
  await page.findByRole('heading', { level: 1, name: 'venda' })
  expect(page.getByRole('alert').textContent).toMatch(/^A última execução falhou: /)
})

test('o tratamento retido diz o que o retém e a versão que segue, como a página da tabela', async () => {
  openTreatment(
    server,
    lastRunOf({
      lastRun: { status: 'HELD', tests: [], at: '2026-11-26T18:00:00.000Z' },
      tests: [versionView(match({ kind: 'COUNT' }), endOf('FAIL', 1))],
      lastBuiltAt: '2026-11-26T17:05:00.000Z',
    }),
  )
  const page = await main()
  expect(
    await page.findByText(
      'Travada: segue a versão das 14:05 · Conferência: Falhou: o número não bateu',
    ),
  ).toBeTruthy()
})

test('o tratamento em dia não mostra aviso', async () => {
  openTreatment(server, lastRunOf({ lastRun: built() }))
  const page = await main()
  await page.findByRole('heading', { level: 1, name: 'venda' })
  expect(page.queryByRole('alert')).toBeNull()
  expect(page.queryByText(/Travada/)).toBeNull()
})
