import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import {
  bound,
  built,
  LIST,
  listOf,
  MODEL_ID,
  modelOf,
  openTreatment,
  venda,
  version,
} from '../test-hub.tsx'

// O tratamento e a proposta (#2193, critério 21): SQL da versão ligada, versões, testes,
// rodadas com início e duração, a diferença da proposta e o Ligar de quem aprova.
const server = hubServer()
const PAGE = `${LIST}/treatments/venda`
const ACTIVE = bound({ sql: 'select nunota\nfrom bronze.sankhya__notas' })
const PROPOSAL = version({
  number: 2,
  hash: 'c'.repeat(64),
  sql: 'select nunota, vlrnota\nfrom bronze.sankhya__notas',
  proposedBy: 'Bia',
})

function held(may?: { approveTreatment: boolean }) {
  return {
    path: PAGE,
    ...(may === undefined ? {} : { may }),
    view: {
      list: listOf({ tables: [venda({ active: ACTIVE, proposal: PROPOSAL, lastRun: built() })] }),
      models: { [MODEL_ID]: modelOf({ versions: [PROPOSAL, ACTIVE] }) },
    },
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

test('a página mostra o SQL da versão ligada, as versões, os testes e as rodadas com início e duração', async () => {
  openTreatment(server, held())
  const page = await main()

  expect(await page.findByRole('heading', { name: /gold\.venda/ })).toBeTruthy()
  const sql = within(page.getByRole('region', { name: 'SQL da versão ligada' }))
  expect(sql.getByText('select nunota')).toBeTruthy()
  expect(page.getByRole('heading', { name: 'Versões' })).toBeTruthy()
  expect(page.getByText('v1')).toBeTruthy()
  expect(page.getByRole('heading', { name: 'Testes' })).toBeTruthy()
  const runs = within(page.getByRole('region', { name: 'Rodadas' }))
  expect(await runs.findByText(/2 min 14 s/)).toBeTruthy()
  expect(runs.getAllByText(/^(14:00|17:00)$/).length).toBeGreaterThan(0)
})

test('a proposta mostra a diferença, quem propôs e Ligar para quem aprova; aprovar some com o número do item', async () => {
  const opened = openTreatment(server, held())
  const page = await main()

  const proposal = within(await page.findByRole('region', { name: /Proposta/ }))
  expect(proposal.getByText(/Bia/)).toBeTruthy()
  expect(proposal.getByText('- select nunota')).toBeTruthy()
  expect(proposal.getByText('+ select nunota, vlrnota')).toBeTruthy()
  const navigation = within(screen.getByRole('navigation', { name: 'Dados' }))
  expect((await navigation.findByRole('link', { name: /Tratamentos/ })).textContent).toContain('1')

  fireEvent.click(page.getByRole('button', { name: 'Ligar' }))
  const card = within(await screen.findByRole('alertdialog', { name: 'Ligar venda v2?' }))
  // The Hub now answers the proposal as the active version, as approving leaves it.
  opened.view.list = listOf({
    tables: [
      venda({ active: { ...PROPOSAL, approvedBy: 'Ana', approvedAt: PROPOSAL.proposedAt } }),
    ],
  })
  opened.view.models[MODEL_ID] = modelOf({
    versions: [{ ...PROPOSAL, approvedBy: 'Ana', approvedAt: PROPOSAL.proposedAt }, ACTIVE],
  })
  fireEvent.click(card.getByRole('button', { name: 'Ligar' }))

  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  await waitFor(() =>
    expect(navigation.getByRole('link', { name: 'Tratamentos' }).textContent).not.toContain('1'),
  )
  expect((await page.findAllByText(/v2/)).length).toBeGreaterThan(0)
})

test('quem só propõe vê a proposta sem Ligar', async () => {
  openTreatment(server, held({ approveTreatment: false }))
  const page = await main()
  expect(await page.findByRole('region', { name: /Proposta/ })).toBeTruthy()
  expect(page.queryByRole('button', { name: 'Ligar' })).toBeNull()
  expect(page.getByRole('button', { name: 'Propor mudança' })).toBeTruthy()
})

test('um tratamento que não existe dá não encontrado', async () => {
  openTreatment(server, { path: `${LIST}/treatments/nada` })
  const page = await main()
  expect(await page.findByRole('heading', { name: /Não encontramos/ })).toBeTruthy()
  expect(page.queryByRole('button', { name: 'Propor mudança' })).toBeNull()
})
