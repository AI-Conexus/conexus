import { FAILURES } from '@conexus/hub-api'
import { screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { LAKE_TABLE_ID } from '../../copies/test-hub.tsx'
import { LIST, listOf, MODEL_ID, modelOf, notas, openTreatment, venda } from '../test-hub.tsx'

// One address for a lake table, by its layer and its SQL name, and the old ones that lead to it (#2136, U4).
const server = hubServer()

const VIEW = {
  list: listOf({ tables: [notas(), venda()] }),
  models: { [MODEL_ID]: modelOf() },
}

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

test.each([
  [
    'uma tabela Bronze pelo id',
    `${LIST}/lake/${LAKE_TABLE_ID}?tab=columns`,
    `${LIST}/bronze/sankhya__notas`,
    '?tab=columns',
  ],
  [
    'uma tabela Prata pelo nome',
    `${LIST}/treated/sankhya__notas?tab=columns`,
    `${LIST}/silver/sankhya__notas`,
    '?tab=columns',
  ],
  [
    'uma tabela Ouro pelo id',
    `${LIST}/business/${MODEL_ID}?tab=sql`,
    `${LIST}/gold/venda`,
    '?tab=sql',
  ],
  [
    'uma tabela pela empresa pelo id e por inteiro',
    `/companies/${COMPANY.id}/data/lake/${LAKE_TABLE_ID}`,
    `${LIST}/bronze/sankhya__notas`,
    '',
  ],
])(
  'o endereço antigo de %s leva ao endereço pelo nome, com a aba',
  async (_name, old, path, search) => {
    const { history } = openTreatment(server, { path: old, view: VIEW })
    await main()
    await waitFor(() => expect(history.location.pathname).toBe(path))
    expect(history.location.search).toBe(search)
  },
)

test('o endereço antigo sai do histórico: voltar não o reabre', async () => {
  const { history } = openTreatment(server, {
    path: `${LIST}/treated/sankhya__notas`,
    view: VIEW,
  })
  await main()
  await waitFor(() => expect(history.location.pathname).toBe(`${LIST}/silver/sankhya__notas`))
  expect(history.length).toBe(1)
})

test.each([
  [
    'um id de tabela Bronze que não é de nenhuma',
    `${LIST}/lake/22222222-2222-4222-8222-222222222222`,
  ],
  ['um id de tratamento que não existe', `${LIST}/business/22222222-2222-4222-8222-222222222222`],
  ['uma camada que não existe', `${LIST}/platinum/sankhya__notas`],
  ['um nome que não é de tabela', `${LIST}/silver/Nao-e-um-nome`],
])('%s é a página que não existe', async (_name, path) => {
  openTreatment(server, { path, view: VIEW })
  expect(await screen.findByText(FAILURES.NOT_FOUND.phrase)).toBeTruthy()
})

test.each([
  ['Bronze', `${LIST}/bronze/sankhya__notas`, 'bronze.sankhya__notas'],
  ['Prata', `${LIST}/silver/sankhya__notas`, 'silver.sankhya__notas'],
  ['Ouro', `${LIST}/gold/venda`, 'gold.venda'],
])('o mesmo endereço abre a página de uma tabela %s', async (_layer, path, title) => {
  const { history } = openTreatment(server, { path, view: VIEW })
  const page = await main()
  expect(await page.findAllByText(title)).not.toHaveLength(0)
  expect(history.location.pathname).toBe(path)
})
