import { screen, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { LIST, openData } from '../../../hub/copies/test-hub.tsx'
import { openQueries } from '../../../hub/queries/test-hub.tsx'
import {
  bound,
  listOf,
  MODEL_ID,
  modelOf,
  openTreatment,
  venda,
} from '../../../hub/treatment/test-hub.tsx'
import { hubServer } from '../../../platform/test-hub.tsx'

const server = hubServer()

test.each([
  ['?layer=treated&folder=vendas', '?layer=silver&folder=vendas'],
  ['?layer=business', '?layer=gold'],
  ['?folder=sankhya', '?layer=bronze&folder=sankhya'],
])('redirects the old Data address %s to the Catalog', async (old, canonical) => {
  const history = openData(server, {}, `${LIST}${old}`)
  await screen.findByRole('main')
  await waitFor(() => expect(history.location.href).toBe(`${LIST}/catalog${canonical}`))
})

// Critério 22 (#2193): o endereço antigo do Ouro nas abas SQL e Versões abre o tratamento.
test.each(['sql', 'versions'])(
  'tratamento: /data/gold/<nome>?tab=%s abre a página do tratamento',
  async (tab) => {
    const { history } = openTreatment(server, {
      path: `${LIST}/gold/venda?tab=${tab}`,
      view: {
        list: listOf({ tables: [venda({ active: bound() })] }),
        models: { [MODEL_ID]: modelOf({ versions: [bound()] }) },
      },
    })
    await screen.findByRole('main')
    await waitFor(() => expect(history.location.href).toBe(`${LIST}/treatments/venda`))
    expect(await screen.findByRole('heading', { name: 'Versões' })).toBeTruthy()
  },
)

// Critério 26 (#2194): o endereço que o Explorer tinha abre Consultas, com a tabela que dizia.
test.each([
  ['', ''],
  ['?table=bronze.sankhya__notas', '?table=bronze.sankhya__notas'],
])('explorer: /data/explorer%s abre /data/queries%s', async (old, canonical) => {
  const { history } = openQueries(server, {}, `${LIST}/explorer${old}`)
  await screen.findByRole('main')
  await waitFor(() => expect(history.location.href).toBe(`${LIST}/queries${canonical}`))
  expect(await screen.findByRole('textbox', { name: 'Consulta' })).toBeTruthy()
})
