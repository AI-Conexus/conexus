import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import {
  bound,
  LIST,
  listOf,
  MODEL_ID,
  modelOf,
  openTreatment,
  venda,
  version,
} from '../test-hub.tsx'

// A proposta (#2193, critério 21): página própria, quem propôs e quando, o SQL inteiro com as
// linhas que mudam marcadas e contadas, e Aprovar a vN só para quem aprova.
const server = hubServer()
const PAGE = `${LIST}/treatments/venda`
const ACTIVE = bound({ sql: 'select nunota\nfrom bronze.sankhya__notas' })
const PROPOSAL = version({
  number: 2,
  hash: 'c'.repeat(64),
  sql: 'select nunota, vlrnota\nfrom bronze.sankhya__notas',
  proposedBy: 'Bia',
})
const APPROVED = { ...PROPOSAL, approvedBy: 'Ana', approvedAt: PROPOSAL.proposedAt }

function held(fields: { may?: { approveTreatment: boolean }; active?: typeof ACTIVE | null } = {}) {
  const active = fields.active === undefined ? ACTIVE : fields.active
  return {
    path: `${PAGE}/proposal`,
    ...(fields.may === undefined ? {} : { may: fields.may }),
    view: {
      list: listOf({ tables: [venda({ active, proposal: PROPOSAL })] }),
      models: {
        [MODEL_ID]: modelOf({ versions: active === null ? [PROPOSAL] : [PROPOSAL, active] }),
      },
    },
  }
}

const BAND = 'Só o dono ou o administrador aprova. Você pode ler a proposta.'

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

test('a proposta tem página própria: o caminho, quem propôs, o SQL inteiro com o que muda marcado e contado', async () => {
  openTreatment(server, held())
  const page = await main()

  expect(await page.findByRole('heading', { level: 1, name: 'v2 de venda' })).toBeTruthy()
  const path = within(page.getByRole('navigation', { name: 'breadcrumb' }))
  expect(path.getAllByRole('link').map((link) => link.textContent)).toEqual([
    'Tratamentos',
    'venda',
  ])
  expect(path.getByRole('link', { name: 'venda' }).getAttribute('href')).toBe(PAGE)
  expect(page.getByText('Proposta v2')).toBeTruthy()
  expect(page.queryByText(BAND)).toBeNull()
  expect(page.getByText(/^Bia propôs em .+\. Espera o dono ou o administrador\.$/)).toBeTruthy()

  const sql = within(page.getByRole('region', { name: 'SQL, da v1 ativa para a v2' }))
  const lines = sql.getAllByText(/select|from/).map((line) => line.closest('[data-change]'))
  expect(lines.map((line) => line?.getAttribute('data-change'))).toEqual(['gone', 'new', 'same'])
  expect(sql.getByText('- select nunota')).toBeTruthy()
  expect(sql.getByText('+ select nunota, vlrnota')).toBeTruthy()
  expect(page.getByText('+1')).toBeTruthy()
  expect(page.getByText('−1')).toBeTruthy()
  // The capture draws no list of what the SQL reads; the treatment's Origem e linhagem has it.
  expect(page.queryByText('Tabelas que o SQL lê')).toBeNull()
})

test('sem versão ativa, a proposta é toda nova', async () => {
  openTreatment(server, held({ active: null }))
  const page = await main()
  const sql = within(await page.findByRole('region', { name: 'SQL da v2' }))
  expect(sql.getByText('+ select nunota, vlrnota')).toBeTruthy()
  expect(page.getByText('+2')).toBeTruthy()
  expect(page.getByText('−0')).toBeTruthy()
})

test('Aprovar a v2 liga a versão e leva ao tratamento, onde a faixa sai', async () => {
  const opened = openTreatment(server, held())
  const page = await main()

  fireEvent.click(await page.findByRole('button', { name: 'Aprovar a v2' }))
  const card = within(await screen.findByRole('alertdialog', { name: 'Aprovar venda v2?' }))
  // The Hub now answers the proposal as the active version, as approving leaves it.
  opened.view.list = listOf({ tables: [venda({ active: APPROVED })] })
  opened.view.models[MODEL_ID] = modelOf({ versions: [APPROVED, ACTIVE] })
  fireEvent.click(card.getByRole('button', { name: 'Aprovar' }))

  await waitFor(() => expect(opened.history.location.pathname).toBe(PAGE))
  expect(await page.findByText('venda.sql · v2, ativa')).toBeTruthy()
  expect(page.queryByRole('link', { name: /Espera aprovação/ })).toBeNull()
  const navigation = within(screen.getByRole('navigation', { name: 'Dados' }))
  expect(navigation.getByRole('link', { name: 'Tratamentos' }).textContent).not.toContain('1')
})

test('quem só propõe lê a proposta sem Aprovar, com a faixa de quem aprova', async () => {
  openTreatment(server, held({ may: { approveTreatment: false } }))
  const page = await main()
  expect(await page.findByRole('heading', { level: 1, name: 'v2 de venda' })).toBeTruthy()
  expect(page.queryByRole('button', { name: /Aprovar/ })).toBeNull()
  expect(page.getByText(BAND)).toBeTruthy()
})

// Founder, 2026-12-16 ("14: A"): the address of a proposal that no longer waits opens the treatment.
test('o endereço de uma proposta que não espera mais abre a página do tratamento', async () => {
  const opened = openTreatment(server, {
    path: `${PAGE}/proposal`,
    view: {
      list: listOf({ tables: [venda({ active: ACTIVE })] }),
      models: { [MODEL_ID]: modelOf({ versions: [ACTIVE] }) },
    },
  })
  const page = await main()
  expect(await page.findByText('venda.sql · v1, ativa')).toBeTruthy()
  expect(opened.history.location.pathname).toBe(PAGE)
  // Replaced, not pushed: Back must not return to the address that sends the person forward again.
  expect(opened.history.length).toBe(1)
  expect(page.queryByRole('heading', { name: /Não encontramos/ })).toBeNull()
})

test('a proposta de um tratamento que não existe não é encontrada', async () => {
  openTreatment(server, {
    path: `${LIST}/treatments/nenhum/proposal`,
    view: {
      list: listOf({ tables: [venda({ active: ACTIVE })] }),
      models: { [MODEL_ID]: modelOf({ versions: [ACTIVE] }) },
    },
  })
  const page = await main()
  expect(await page.findByRole('heading', { name: /Não encontramos/ })).toBeTruthy()
  expect(page.getByRole('link', { name: 'Tratamentos' })).toBeTruthy()
})

test('quem não lê os tratamentos não vê a proposta', async () => {
  openTreatment(server, { ...held(), role: 'member' })
  const page = await main()
  expect(
    await page.findByText(
      'Seu papel ainda não lê nenhuma tabela. Peça a quem administra a empresa.',
    ),
  ).toBeTruthy()
  expect(page.queryByRole('heading', { name: 'v2 de venda' })).toBeNull()
  expect(page.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
})
