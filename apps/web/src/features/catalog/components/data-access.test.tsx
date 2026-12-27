import { screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { notas } from '../../transformation/test-hub.tsx'
import { LIST, lakeTable, openData, treatedOf } from '../test-hub.tsx'

// Where Dados opens Acessos from, and the path of a copied table through its source (#2146).
const server = hubServer()
const ACCESS = `/${COMPANY.nickname}/settings/access`
const TREATED = treatedOf([notas({ name: 'vendas__norte__metas' })])

async function page() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

async function accessOf(address: string) {
  openData(server, { tables: [lakeTable()], treated: TREATED }, address)
  const main = await page()
  // A folder's actions wait for the list that says the folder is there.
  return (await main.findByRole('link', { name: 'Acessos' })).getAttribute('href')
}

test('o Bronze passa pela fonte', async () => {
  const table = lakeTable()
  openData(server, { tables: [table] }, `${LIST}/bronze/${table.name}`)
  const main = await page()
  await main.findByRole('heading', { level: 1, name: `bronze.${table.name}` })
  const path = main.getByRole('navigation', { name: 'breadcrumb' })
  expect(
    within(path)
      .getAllByRole('listitem')
      .map((one) => one.textContent),
  ).toEqual(['Dados', 'Bronze', 'Sankhya', 'Notas e pedidos'])
  expect(within(path).getByRole('link', { name: 'Sankhya' }).getAttribute('href')).toBe(
    `${LIST}/catalog?layer=bronze&folder=sankhya`,
  )
  expect(main.getByRole('link', { name: 'Acessos' }).getAttribute('href')).toBe(
    `${ACCESS}?tab=resource&layer=bronze&table=sankhya__notas`,
  )
})

test.each([
  ['a pasta da Prata', '?layer=silver&folder=vendas__norte', '&layer=silver&folder=vendas__norte'],
  ['a camada Prata', '?layer=silver', '&layer=silver'],
  ['a pasta do Bronze', '?layer=bronze&folder=sankhya', '&layer=bronze&folder=sankhya'],
  ['a camada Bronze', '?layer=bronze', '&layer=bronze'],
])('Acessos na pasta e na camada: %s', async (_, search, place) => {
  expect(await accessOf(`${LIST}/catalog${search}`)).toBe(`${ACCESS}?tab=resource${place}`)
})

test.each([
  ['a pasta do Bronze', `${LIST}/catalog?layer=bronze&folder=sankhya`],
  ['a camada Prata', `${LIST}/catalog?layer=silver`],
])('um membro sem gerir acessos vê Acessos desligado e quem pode: %s', async (_, address) => {
  openData(server, { tables: [lakeTable()], treated: TREATED }, address, 'developer')
  const main = await page()
  const access = await main.findByRole('button', { name: 'Acessos' })
  expect(access.hasAttribute('disabled')).toBe(true)
  expect(
    main.getByText(
      'Só o dono ou um administrador cria pastas, move tabelas e dá acesso aos dados.',
    ),
  ).toBeTruthy()
})

test('um membro sem gerir acessos não vê Acessos na página da tabela do Bronze', async () => {
  const table = lakeTable()
  openData(
    server,
    { tables: [table], treated: TREATED },
    `${LIST}/bronze/${table.name}`,
    'developer',
  )
  const main = await page()
  await main.findByRole('heading', { level: 1, name: `bronze.${table.name}` })
  expect(main.queryByRole('link', { name: 'Acessos' })).toBeNull()
  expect(main.queryByRole('button', { name: 'Acessos' })).toBeNull()
})
