import { FAILURES } from '@conexus/contracts'
import { screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { LIST, listOf, MODEL_ID, modelOf, notas, openTreatment, venda } from '../test-hub.tsx'

// One address for a lake table, by its layer and its SQL name (#2136, U4).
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
