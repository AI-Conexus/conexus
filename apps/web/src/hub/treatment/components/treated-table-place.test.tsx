import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import {
  built,
  LIST,
  listOf,
  MODEL_ID,
  modelOf,
  notas,
  openTreatment,
  venda,
} from '../test-hub.tsx'

// Where a treated table sits: its path through the folders, its SQL name with copy, and Acessos (#2146).
const server = hubServer()
const METAS = `${LIST}/treated/vendas__norte__metas`

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

function openMetas(may: { manageDataGrants?: boolean } = {}) {
  openTreatment(server, {
    path: METAS,
    view: { list: listOf({ tables: [notas({ name: 'vendas__norte__metas' })] }) },
    may,
  })
}

test('a página da tabela tem o rótulo por título e o nome do SQL embaixo', async () => {
  openMetas()
  const page = await main()
  const title = await page.findByRole('heading', { level: 1, name: 'Notas e pedidos' })
  expect(title.nextElementSibling?.textContent).toBe('silver.vendas__norte__metas')
  expect(page.getByRole('button', { name: 'Copiar silver.vendas__norte__metas' })).toBeTruthy()
})

test('o caminho passa pelas pastas', async () => {
  openMetas()
  const page = await main()
  await page.findByRole('heading', { level: 1, name: 'Notas e pedidos' })
  const path = page.getByRole('navigation', { name: 'breadcrumb' })
  expect(
    within(path)
      .getAllByRole('listitem')
      .map((one) => one.textContent),
  ).toEqual(['Dados', 'Prata', 'vendas', 'norte', 'Notas e pedidos'])
  expect(within(path).getByRole('link', { name: 'vendas' }).getAttribute('href')).toBe(
    `${LIST}?layer=treated&folder=vendas`,
  )
  expect(within(path).getByRole('link', { name: 'norte' }).getAttribute('href')).toBe(
    `${LIST}?layer=treated&folder=vendas__norte`,
  )
})

test('Acessos abre Ajustes no lugar da tabela', async () => {
  openMetas()
  const page = await main()
  const access = await page.findByRole('link', { name: 'Acessos' })
  expect(access.getAttribute('href')).toBe(
    `/companies/${COMPANY.id}/settings/access?tab=resource&layer=silver&table=vendas__norte__metas`,
  )
})

test('um membro sem gerir acessos vê Acessos desligado e quem pode', async () => {
  openMetas({ manageDataGrants: false })
  const page = await main()
  await page.findByRole('heading', { level: 1, name: 'Notas e pedidos' })
  expect(page.queryByRole('link', { name: 'Acessos' })).toBeNull()
  expect(page.getByRole('button', { name: 'Acessos' }).hasAttribute('disabled')).toBe(true)
  expect(
    page.getByText(
      'Só o dono ou um administrador cria pastas, move tabelas e dá acesso aos dados.',
    ),
  ).toBeTruthy()
})

test('o Ouro tem o nome do SQL no título, o caminho pela pasta e Acessos', async () => {
  openTreatment(server, {
    path: `${LIST}/business/${MODEL_ID}`,
    view: {
      list: listOf({ tables: [venda({ name: 'vendas__metas' })] }),
      models: { [MODEL_ID]: modelOf({ name: 'vendas__metas' }) },
    },
  })
  const page = await main()
  const title = await page.findByRole('heading', { level: 1, name: /^gold\.vendas__metas/ })
  expect(within(title).getByRole('button', { name: 'Copiar gold.vendas__metas' })).toBeTruthy()
  const path = page.getByRole('navigation', { name: 'breadcrumb' })
  expect(
    within(path)
      .getAllByRole('listitem')
      .map((one) => one.textContent),
  ).toEqual(['Dados', 'Ouro', 'vendas', 'metas'])
  expect(page.getByRole('link', { name: 'Acessos' }).getAttribute('href')).toBe(
    `/companies/${COMPANY.id}/settings/access?tab=resource&layer=gold&table=vendas__metas`,
  )
})

test('uma tabela movida continua dizendo de onde vem', async () => {
  openTreatment(server, {
    path: `${LIST}/treated/vendas__notas`,
    view: { list: listOf({ tables: [notas({ name: 'vendas__notas', lastRun: built() })] }) },
  })
  const page = await main()
  fireEvent.click(await page.findByRole('tab', { name: 'De onde vem' }))
  const link = await page.findByRole('link', { name: 'Bronze › sankhya__notas' })
  expect(link.getAttribute('href')).toBe(
    `/companies/${COMPANY.id}/data/lake/11111111-1111-4111-8111-111111111111`,
  )
})
