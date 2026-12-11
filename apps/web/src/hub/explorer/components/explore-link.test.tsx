import { screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { LIST as DATA, lakeTable, openData } from '../../copies/test-hub.tsx'
import {
  listOf,
  MODEL_ID,
  modelOf,
  notas,
  openTreatment,
  venda,
  version,
} from '../../treatment/test-hub.tsx'
import { catalogRead, catalogTable } from '../test-hub.tsx'

// Explorar on the page of a lake, treated and business table: only for a table the catalog lists.
const server = hubServer()
const TABLE = lakeTable()
const LAKE = `${DATA}/lake/${TABLE.id}`
const NOTAS = `${DATA}/treated/sankhya__notas`
const VENDA = `${DATA}/business/${MODEL_ID}`

function explorerAt(table: string): string {
  return `${DATA}/explorer?table=${encodeURIComponent(table)}`
}

async function link() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main')).findByRole('link', { name: 'Explorar' })
}

/** Resolves when the page has its catalog, so the absence of the button is an answer and not a wait. */
function catalogAnswered() {
  let answered = false
  server.events.on('response:mocked', ({ request }) => {
    answered ||= request.url.endsWith('/data/catalog')
  })
  return () => waitFor(() => expect(answered).toBe(true))
}

test('Explorar só com a tabela: a tabela copiada que o catálogo lista abre o Explorer em bronze', async () => {
  server.use(catalogRead([catalogTable('bronze', TABLE.name, 'Notas e pedidos')]))
  openData(server, { tables: [TABLE] }, LAKE)
  expect((await link()).getAttribute('href')).toBe(explorerAt(`bronze.${TABLE.name}`))
})

test('Explorar só com a tabela: uma tabela fora do catálogo da pessoa não tem o botão', async () => {
  server.use(catalogRead([catalogTable('bronze', 'sankhya__outra', 'Outra')]))
  const answered = catalogAnswered()
  openData(server, { tables: [TABLE] }, LAKE)
  await screen.findByRole('heading', { name: TABLE.label['pt-BR'] })
  await answered()
  expect(screen.queryByRole('link', { name: 'Explorar' })).toBeNull()
})

test('Explorar só com a tabela: a tabela tratada que o catálogo lista abre o Explorer em silver', async () => {
  server.use(catalogRead([catalogTable('silver', 'sankhya__notas', 'Notas e pedidos')]))
  openTreatment(server, { view: { list: listOf({ tables: [notas()] }) }, path: NOTAS })
  expect((await link()).getAttribute('href')).toBe(explorerAt('silver.sankhya__notas'))
})

test('Explorar só com a tabela: o tratamento construído abre o Explorer em gold', async () => {
  server.use(catalogRead([catalogTable('gold', 'venda', 'Venda')]))
  openTreatment(server, {
    view: { list: listOf({ tables: [venda()] }), models: { [MODEL_ID]: modelOf() } },
    path: VENDA,
  })
  expect((await link()).getAttribute('href')).toBe(explorerAt('gold.venda'))
})

test('Explorar só com a tabela: um tratamento que só tem proposta não tem o botão', async () => {
  server.use(catalogRead([]))
  const answered = catalogAnswered()
  openTreatment(server, {
    view: {
      list: listOf({ tables: [venda()] }),
      models: { [MODEL_ID]: modelOf({ versions: [version()] }) },
    },
    path: VENDA,
  })
  await screen.findByRole('button', { name: 'Ligar' })
  await answered()
  expect(screen.queryByRole('link', { name: 'Explorar' })).toBeNull()
})
