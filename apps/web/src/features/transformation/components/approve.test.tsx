import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { delay } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import {
  bound,
  LIST,
  listOf,
  MODEL_ID,
  modelOf,
  notas,
  openTreatment,
  refused,
  venda,
  version,
} from '../test-hub.tsx'
import { accepted, match } from '../test-tests.ts'

// Aprovar: the card with the SQL, the tables it reads and what happens after the yes.
const server = hubServer()
const SQL_TWO = "select nunota, vlrnota\nfrom bronze.sankhya__notas\nwhere status <> 'C'"
const TWO = version({ number: 2, hash: 'c'.repeat(64), sql: SQL_TWO })
const SQL_THREE = 'select nunota\nfrom silver.sankhya__notas'
const THREE = version({
  number: 3,
  hash: 'd'.repeat(64),
  sql: SQL_THREE,
  inputs: [{ layer: 'silver', table: 'sankhya__notas' }],
})
function APPROVE_PATH(number: number): string {
  return `/api/companies/${COMPANY.id}/data/treated/models/${MODEL_ID}/versions/${number}/approve`
}

const APPROVE = /^Aprovar a v\d+$/

function waiting(proposal = TWO) {
  return {
    path: `${LIST}/treatments/venda/proposal`,
    view: {
      list: listOf({ tables: [venda({ active: bound(), proposal })] }),
      models: { [MODEL_ID]: modelOf({ versions: [proposal, bound()] }) },
    },
  }
}

async function openCard() {
  fireEvent.click(await screen.findByRole('button', { name: APPROVE }))
  return within(await screen.findByRole('alertdialog', { name: 'Aprovar venda v2?' }))
}

test('o SQL largo do cartão rola e recebe o foco do teclado', async () => {
  openTreatment(server, waiting())
  const card = await openCard()
  const sql = card.getByRole('region', { name: 'SQL' })
  expect(sql.tabIndex).toBe(0)
})

test('Aprovar abre o cartão com o SQL, as tabelas que ele lê e o que acontece depois', async () => {
  openTreatment(server, waiting())
  const card = await openCard()

  expect(card.getByText('select nunota, vlrnota')).toBeTruthy()
  expect(card.getByText("where status <> 'C'")).toBeTruthy()
  expect(card.getByText('Tabelas que o SQL lê')).toBeTruthy()
  expect(card.getByText('Bronze › sankhya__notas')).toBeTruthy()
  expect(
    card.getByText('A rodada seguinte passa a gravar esta tabela com este SQL. Nada roda agora.'),
  ).toBeTruthy()
})

test('o cartão ocupa a tela abaixo de sm, pelo tamanho page de ui/alert-dialog', async () => {
  openTreatment(server, waiting())
  await openCard()
  const popup = screen.getByRole('alertdialog', { name: 'Aprovar venda v2?' })
  expect(popup.getAttribute('data-slot')).toBe('alert-dialog-content')
  expect(popup.classList.contains('inset-0')).toBe(true)
})

test('o cartão nomeia a tabela tratada pelo rótulo, como De onde vem', async () => {
  const held = waiting(version({ ...THREE, number: 2 }))
  held.view.list = listOf({
    tables: [notas(), venda({ active: bound(), proposal: version({ ...THREE, number: 2 }) })],
  })
  openTreatment(server, held)
  const card = await openCard()
  expect(card.getByText('Prata › Notas e pedidos')).toBeTruthy()
  expect(card.queryByText('Prata › sankhya__notas')).toBeNull()
})

test('Aprovar no cartão manda o hash que a tela leu e a versão, e fecha o cartão', async () => {
  const { sent } = openTreatment(server, waiting())
  const card = await openCard()

  fireEvent.click(card.getByRole('button', { name: 'Aprovar' }))

  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(sent).toEqual([{ method: 'POST', path: APPROVE_PATH(2), body: { hash: 'c'.repeat(64) } }])
})

test('Cancelar não pede nada ao Hub', async () => {
  const { sent } = openTreatment(server, waiting())
  const card = await openCard()

  fireEvent.click(card.getByRole('button', { name: 'Cancelar' }))

  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(sent).toEqual([])
})

test('a faixa de Tratamentos abre a proposta, onde se liga', async () => {
  const { sent } = openTreatment(server, { ...waiting(), path: `${LIST}/treatments` })
  const band = within(await screen.findByRole('region', { name: 'Espera aprovação' }))
  fireEvent.click(band.getByRole('link', { name: /venda/ }))
  const card = await openCard()

  fireEvent.click(card.getByRole('button', { name: 'Aprovar' }))

  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.path).toBe(APPROVE_PATH(2))
})

const STALE = 'Isto mudou depois que você abriu. Sua alteração não foi salva.'
const SEE = 'Ver como está agora'

test('com a proposta mudada por Bia, o cartão avisa sem trocar o que se lê; Ver como está agora mostra a nova, que se liga', async () => {
  const held = openTreatment(server, {
    ...waiting(),
    answers: {
      approve: () => {
        if (held.sent.length > 1) return undefined
        held.view.list = listOf({ tables: [venda({ active: bound(), proposal: THREE })] })
        held.view.models[MODEL_ID] = modelOf({ versions: [THREE, TWO, bound()] })
        return refused('WRITE_STALE')
      },
    },
  })
  const card = await openCard()

  fireEvent.click(card.getByRole('button', { name: 'Aprovar' }))

  expect((await card.findByRole('alert')).textContent).toBe(STALE)
  expect(card.getByText("where status <> 'C'")).toBeTruthy()

  fireEvent.click(card.getByRole('button', { name: SEE }))

  const changed = within(await screen.findByRole('alertdialog', { name: 'Aprovar venda v3?' }))
  expect(changed.queryByRole('alert')).toBeNull()
  expect(changed.getByText('from silver.sankhya__notas')).toBeTruthy()
  expect(changed.getByText('Prata › sankhya__notas')).toBeTruthy()
  expect(changed.queryByText("where status <> 'C'")).toBeNull()

  fireEvent.click(changed.getByRole('button', { name: 'Aprovar' }))

  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(held.sent.map((one) => [one.path, one.body])).toEqual([
    [APPROVE_PATH(2), { hash: 'c'.repeat(64) }],
    [APPROVE_PATH(3), { hash: 'd'.repeat(64) }],
  ])
})

test('com a proposta já aprovada por Bia, a página não sai de baixo do aviso; Ver como está agora leva ao tratamento', async () => {
  const held = openTreatment(server, {
    ...waiting(),
    answers: {
      approve: () => {
        const approved = bound({ ...TWO, approvedBy: 'Bia', approvedAt: TWO.proposedAt })
        held.view.list = listOf({ tables: [venda({ active: approved })] })
        held.view.models[MODEL_ID] = modelOf({ versions: [approved, bound()] })
        return refused('WRITE_STALE')
      },
    },
  })
  const card = await openCard()

  fireEvent.click(card.getByRole('button', { name: 'Aprovar' }))

  expect((await card.findByRole('alert')).textContent).toBe(STALE)
  expect(held.history.location.pathname).toBe(`${LIST}/treatments/venda/proposal`)

  fireEvent.click(card.getByRole('button', { name: SEE }))

  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  await waitFor(() => expect(held.history.location.pathname).toBe(`${LIST}/treatments/venda`))
  expect(held.sent).toHaveLength(1)
})

test('uma falha do Hub fica acima dos botões e o cartão não fecha', async () => {
  openTreatment(server, {
    ...waiting(),
    answers: { approve: () => refused('DATABASE_UNAVAILABLE') },
  })
  const card = await openCard()

  fireEvent.click(card.getByRole('button', { name: 'Aprovar' }))

  const alert = await card.findByRole('alert')
  expect(alert.textContent).toContain('banco')
  expect(screen.getByRole('alertdialog', { name: 'Aprovar venda v2?' })).toBeTruthy()
  expect(card.getByRole('button', { name: 'Aprovar' }).hasAttribute('disabled')).toBe(false)
})

test('enquanto aprova, o botão do cartão fica ocupado', async () => {
  openTreatment(server, {
    ...waiting(),
    answers: {
      approve: async () => {
        await delay(200)
        return refused('DATABASE_UNAVAILABLE')
      },
    },
  })
  const card = await openCard()

  fireEvent.click(card.getByRole('button', { name: 'Aprovar' }))

  expect((await card.findByRole('button', { name: 'Aprovando…' })).hasAttribute('disabled')).toBe(
    true,
  )
  await card.findByRole('alert')
})

test('sem proposta à espera não há Aprovar', async () => {
  openTreatment(server, {
    path: `${LIST}/treatments/venda`,
    view: {
      list: listOf({ tables: [venda({ active: bound() })] }),
      models: { [MODEL_ID]: modelOf({ versions: [bound()] }) },
    },
  })
  expect(await screen.findByRole('button', { name: 'Propor mudança' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: APPROVE })).toBeNull()
  expect(screen.queryByRole('link', { name: /Espera aprovação/ })).toBeNull()
})

test('quem pode propor mas não aprovar não vê Aprovar em Tratamentos, e ainda vê Novo tratamento', async () => {
  const held = { ...waiting(), may: { approveTreatment: false } }
  openTreatment(server, { ...held, path: `${LIST}/treatments` })
  expect(await screen.findByRole('region', { name: 'Espera aprovação' })).toBeTruthy()
  expect(await screen.findByRole('button', { name: 'Novo tratamento' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: APPROVE })).toBeNull()
})

test('quem pode propor mas não ligar vê a proposta, com a diferença, sem Aprovar', async () => {
  openTreatment(server, { ...waiting(), may: { approveTreatment: false } })
  expect(await screen.findByRole('heading', { name: 'v2 de venda' })).toBeTruthy()
  expect(await screen.findByRole('region', { name: 'SQL, da v1 ativa para a v2' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: APPROVE })).toBeNull()
})

test('o cartão lista os testes da proposta, com o nível e o SELECT da Conferência', async () => {
  const tests = [
    accepted('tipmov', ['V', 'P']),
    match({ kind: 'SUM', column: 'vlrnota' }, 'teste_2', 'select sum(v) from bronze.notas'),
  ]
  openTreatment(server, waiting(version({ number: 2, hash: 'c'.repeat(64), tests })))
  const card = await openCard()

  const list = within(card.getByRole('list', { name: 'Testes' }))
  expect(list.getByText('tipmov: valores aceitos V, P · Trava')).toBeTruthy()
  expect(list.getByText('Conferência: soma de vlrnota · Trava')).toBeTruthy()
  const control = list.getByRole('region', { name: 'A soma de vlrnota bate com' })
  expect(control.textContent?.trim()).toBe('select sum(v) from bronze.notas')
  expect(card.queryByText('Sem testes')).toBeNull()
})

test('o cartão de uma proposta sem testes diz Sem testes', async () => {
  openTreatment(server, waiting())
  const card = await openCard()

  expect(card.getByText('Sem testes')).toBeTruthy()
})
