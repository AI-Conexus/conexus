import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import {
  LIST,
  listOf,
  MODEL_ID,
  modelOf,
  notas,
  openTreatment,
  refused,
  venda,
} from '../test-hub.tsx'

// The old name of a Prata or Ouro table a move renamed opens the table under its name now (#2136, U5).
const server = hubServer()

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

test.each([
  ['Prata', 'silver', 'sankhya__notas', 'vendas__notas', notas({ name: 'vendas__notas' })],
  ['Ouro', 'gold', 'venda', 'vendas__venda', venda({ name: 'vendas__venda' })],
] as const)(
  'o nome antigo de uma tabela %s movida leva ao nome de agora, guardando a aba',
  async (_layer, layer, old, now, table) => {
    const { history } = openTreatment(server, {
      path: `${LIST}/${layer}/${old}?tab=quality`,
      view: {
        list: listOf({ tables: [table] }),
        models: { [MODEL_ID]: modelOf({ name: now }) },
        moved: { [`${layer}.${old}`]: now },
      },
    })
    await main()
    await waitFor(() => expect(history.location.pathname).toBe(`${LIST}/${layer}/${now}`))
    expect(history.location.search).toBe('?tab=quality')
    expect(history.length).toBe(1)
  },
)

test('um nome que nenhuma mudança deixou diz que a tabela não existe mais', async () => {
  const { history } = openTreatment(server, {
    path: `${LIST}/silver/vendas__notas`,
    view: { list: listOf({ tables: [notas()] }) },
  })
  const page = await main()
  expect(await page.findByText('Esta tabela não existe mais')).toBeTruthy()
  expect(history.location.pathname).toBe(`${LIST}/silver/vendas__notas`)
})

test('quando o Hub não responde sobre o nome antigo, a página diz que não leu e deixa tentar de novo', async () => {
  let asked = 0
  openTreatment(server, {
    path: `${LIST}/silver/vendas__notas`,
    view: { list: listOf({ tables: [notas()] }) },
    answers: {
      moved: () => {
        asked += 1
        return asked === 1 ? refused('DATABASE_UNAVAILABLE') : refused('NOT_FOUND')
      },
    },
  })
  const page = await main()
  fireEvent.click(await page.findByRole('button', { name: 'Tentar de novo' }))
  expect(await page.findByText('Esta tabela não existe mais')).toBeTruthy()
  expect(asked).toBe(2)
})
