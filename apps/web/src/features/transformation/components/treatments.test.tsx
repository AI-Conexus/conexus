import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../lib/test-hub.tsx'
import {
  bound,
  built,
  LIST,
  listOf,
  NEW_ID,
  notas,
  openTreatment,
  venda,
  version,
} from '../test-hub.tsx'

// Tratamentos (#2193, critério 20): a proposta à espera no alto, as duas listas e quem pode o quê.
const server = hubServer()
const PAGE = `${LIST}/treatments`

function waiting() {
  return listOf({
    lastRun: { state: 'DONE', at: '2026-11-26T17:05:00.000Z' },
    tables: [
      notas({ lastRun: built() }),
      venda({
        active: bound(),
        proposal: version({ number: 2, proposedBy: 'Bia', proposedAt: '2026-11-26T18:00:00.000Z' }),
        lastRun: built(),
      }),
    ],
  })
}

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

test('Tratamentos mostra a proposta à espera, as duas listas e as colunas aprovadas', async () => {
  openTreatment(server, { path: PAGE, view: { list: waiting() } })
  const page = await main()

  expect(await page.findByRole('heading', { name: 'Tratamentos' })).toBeTruthy()
  expect(
    page.getByText(
      'O SQL que leva o Bronze à Prata e a Prata ao Ouro. Quem é técnico propõe; o dono ou o administrador aprova.',
    ),
  ).toBeTruthy()
  const band = within(page.getByRole('region', { name: 'Espera aprovação' }))
  expect(band.queryByRole('heading')).toBeNull()
  const proposal = band.getByRole('link', { name: /venda/ })
  // The band names the table as the capture does: the Ouro circle, then `gold.<name>`.
  const named = within(proposal).getByText('gold.venda')
  expect(named.previousElementSibling?.getAttribute('data-layer')).toBe('gold')
  expect(proposal.getAttribute('href')).toBe(`${PAGE}/venda/proposal`)
  expect(band.getByText(/v2/)).toBeTruthy()
  expect(band.getByText(/Bia/)).toBeTruthy()

  expect(page.getByRole('heading', { name: 'Do Bronze à Prata' })).toBeTruthy()
  expect(page.getByText(/Última execução/)).toBeTruthy()
  expect(page.getByRole('button', { name: 'Rodar agora' })).toBeTruthy()
  expect(page.getByRole('button', { name: 'Novo tratamento' })).toBeTruthy()

  const silver = within(page.getByRole('table', { name: 'Do Bronze à Prata' }))
  for (const head of ['Tratamento', 'Lê de', 'Versão', 'Última']) {
    expect(silver.getByRole('columnheader', { name: head })).toBeTruthy()
  }
  expect(silver.getByRole('link', { name: 'sankhya__notas' })).toBeTruthy()
  expect(silver.getByText('—')).toBeTruthy()
  // Última says the hour of a run that wrote the table.
  expect(silver.getByText(/^\d\d:\d\d$/)).toBeTruthy()

  expect(page.getByRole('heading', { name: 'Da Prata ao Ouro' })).toBeTruthy()
  const gold = within(page.getByRole('table', { name: 'Da Prata ao Ouro' }))
  expect(gold.getByRole('link', { name: 'venda' }).getAttribute('href')).toBe(`${PAGE}/venda`)
  expect(gold.getByText('v2 espera')).toBeTruthy()
  // What a treatment reads is said once, by its SQL name.
  expect(gold.getByText('bronze.sankhya__notas')).toBeTruthy()
  expect(gold.queryByText(/Bronze ›/)).toBeNull()
})

test('o item Tratamentos acende com o número de propostas à espera', async () => {
  openTreatment(server, { path: PAGE, view: { list: waiting() } })
  const navigation = within(await screen.findByRole('navigation', { name: 'Dados' }))
  const item = await navigation.findByRole('link', { name: /Tratamentos/ })
  expect(item.getAttribute('aria-current')).toBe('page')
  expect(item.textContent).toContain('1')
  expect(
    within(navigation.getByRole('group', { name: 'Transformar' })).getByRole('link', {
      name: /Tratamentos/,
    }),
  ).toBeTruthy()
})

test('sem approveTreatment não há Rodar agora, e Novo tratamento fica', async () => {
  openTreatment(server, {
    path: PAGE,
    view: { list: waiting() },
    may: { approveTreatment: false, proposeTreatment: true },
  })
  const page = await main()
  expect(await page.findByRole('button', { name: 'Novo tratamento' })).toBeTruthy()
  expect(page.queryByRole('button', { name: 'Rodar agora' })).toBeNull()
})

test('quem não lê os tratamentos lê a frase do papel, sem botões nem falha', async () => {
  openTreatment(server, { path: PAGE, view: { list: waiting() }, role: 'member' })
  const page = await main()
  expect(await page.findByText(/Seu papel ainda não lê nenhuma tabela/)).toBeTruthy()
  expect(page.queryByRole('button', { name: 'Novo tratamento' })).toBeNull()
  expect(page.queryByRole('button', { name: 'Rodar agora' })).toBeNull()
  expect(page.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
})

test('a rodada aberta mostra Rodando e Parar; a parada diz por quem e às que horas', async () => {
  openTreatment(server, {
    path: PAGE,
    view: {
      list: listOf({
        lastRun: { state: 'RUNNING', since: '2026-11-26T17:00:00.000Z', stopping: false },
        tables: [notas()],
      }),
    },
  })
  const page = await main()
  expect(await page.findByText('Rodando')).toBeTruthy()
  expect(page.getByRole('button', { name: 'Parar' })).toBeTruthy()
})

test('a rodada parada diz Parada por quem às que horas', async () => {
  openTreatment(server, {
    path: PAGE,
    view: {
      list: listOf({
        lastRun: {
          state: 'STOPPED',
          stoppedBy: { name: 'Ana' },
          at: '2026-11-26T17:05:00.000Z',
        },
        tables: [notas()],
      }),
    },
  })
  const page = await main()
  expect(await page.findByText(/Parada por Ana às/)).toBeTruthy()
})

test('sem tratamento do Ouro, só a lista do Bronze à Prata aparece', async () => {
  openTreatment(server, { path: PAGE, view: { list: listOf({ tables: [notas()] }) } })
  const page = await main()
  expect(await page.findByRole('heading', { name: 'Do Bronze à Prata' })).toBeTruthy()
  expect(page.queryByRole('heading', { name: 'Da Prata ao Ouro' })).toBeNull()
  expect(page.queryByRole('region', { name: 'Espera aprovação' })).toBeNull()
})

test('a Última de cada estado segue a tabela de frescor', async () => {
  const held = notas({
    lastRun: { status: 'HELD', tests: [], at: '2026-11-26T17:05:00.000Z' },
    lastBuiltAt: '2026-11-25T17:05:00.000Z',
  })
  openTreatment(server, { path: PAGE, view: { list: listOf({ tables: [held] }) } })
  const page = await main()
  expect(await page.findByText(/Retida na última execução/)).toBeTruthy()
})

// Founder, 2026-12-16 ("15: A"): on a Prata table, Abrir o tratamento opens Tratamentos on its row.
test('Abrir o tratamento de uma tabela da Prata abre Tratamentos na linha dela', async () => {
  const list = listOf({
    tables: [
      notas({ lastRun: built() }),
      notas({ id: NEW_ID, name: 'sankhya__itens', lastRun: built() }),
    ],
  })
  const opened = openTreatment(server, { path: `${LIST}/silver/sankhya__notas`, view: { list } })
  const page = await main()
  fireEvent.click(await page.findByRole('link', { name: 'Abrir o tratamento' }))

  const silver = within(await page.findByRole('table', { name: 'Do Bronze à Prata' }))
  expect(opened.history.location.pathname).toBe(PAGE)
  function row(name: string) {
    return silver.getByRole('link', { name }).closest('tr')
  }
  expect(row('sankhya__notas')?.getAttribute('aria-current')).toBe('true')
  expect(row('sankhya__itens')?.getAttribute('aria-current')).toBeNull()
})

test('Tratamentos sem tabela no endereço não marca linha nenhuma', async () => {
  openTreatment(server, { path: PAGE, view: { list: waiting() } })
  const page = await main()
  const silver = within(await page.findByRole('table', { name: 'Do Bronze à Prata' }))
  expect(
    silver
      .getByRole('link', { name: 'sankhya__notas' })
      .closest('tr')
      ?.getAttribute('aria-current'),
  ).toBeNull()
})

test.each([
  ['uma proposta à espera', version({ number: 2 }), 'Tratamentos1'],
  ['nenhuma proposta', null, 'Tratamentos'],
])('o número de Tratamentos: com %s o item diz %s', async (_, proposal, text) => {
  openTreatment(server, {
    path: PAGE,
    view: { list: listOf({ tables: [notas(), venda({ active: bound(), proposal })] }) },
  })
  const navigation = within(await screen.findByRole('navigation', { name: 'Dados' }))
  await (await main()).findByRole('table', { name: 'Da Prata ao Ouro' })
  expect(navigation.getByRole('link', { name: /Tratamentos/ }).textContent).toBe(text)
})
