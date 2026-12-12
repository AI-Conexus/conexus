import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { notas, venda } from '../../treatment/test-hub.tsx'
import { LIST, lakeTable, openData, treatedOf } from '../test-hub.tsx'

// The folders of Dados in the page: folders first, the folder in the address, and its states (#2141).
const server = hubServer()

/** The main of Dados, once the frame with its tree is up and the opening screen is gone. */
async function page() {
  await screen.findByRole('navigation', { name: 'Dados' })
  return within(screen.getByRole('main'))
}

/** The names the rows of the list in `main` link, in order. */
async function rowsOf(label: string) {
  const main = await page()
  const list = within(await main.findByRole('table', { name: label }))
  return list.getAllByRole('row').map((row) => within(row).getAllByRole('link')[0]?.textContent)
}

const FOLDERS = treatedOf([
  notas({ name: 'clientes', label: { 'pt-BR': 'Clientes', en: 'Customers' } }),
  notas({ name: 'vendas__pedidos', label: { 'pt-BR': 'Pedidos', en: 'Orders' } }),
  notas({ name: 'vendas__norte__metas', label: { 'pt-BR': 'Metas', en: 'Targets' } }),
  venda({ name: 'vendas__receita' }),
])

test('Prata: pastas primeiro, depois as tabelas', async () => {
  openData(server, { treated: FOLDERS }, `${LIST}/catalog?layer=silver`)
  expect(await rowsOf('Prata')).toEqual(['vendas', 'Clientes'])
  const main = await page()
  expect(main.getByText('2 tabelas')).toBeTruthy()
  expect(main.queryByRole('heading', { name: /Sankhya · Matriz/ })).toBeNull()
  fireEvent.click(main.getByRole('link', { name: 'vendas' }))
  expect(await main.findByRole('heading', { level: 1, name: 'vendas' })).toBeTruthy()
  expect(await rowsOf('Prata')).toEqual(['norte', 'Pedidos'])
  expect(main.getByText('1 tabela')).toBeTruthy()
  expect(main.getByText('silver.vendas__pedidos')).toBeTruthy()
  expect(main.queryByRole('button', { name: 'Tratar agora' })).toBeNull()
})

test('Ouro: pastas primeiro, e cada linha diz o nome inteiro', async () => {
  openData(
    server,
    { treated: treatedOf([venda(), venda({ id: crypto.randomUUID(), name: 'vendas__receita' })]) },
    `${LIST}/catalog?layer=gold`,
  )
  expect(await rowsOf('Ouro')).toEqual(['vendas', 'gold.venda'])
  const main = await page()
  expect(main.getByRole('button', { name: 'Novo tratamento' })).toBeTruthy()
  fireEvent.click(main.getByRole('link', { name: 'vendas' }))
  expect(await main.findByRole('link', { name: 'gold.vendas__receita' })).toBeTruthy()
  expect(main.queryByRole('link', { name: 'gold.venda' })).toBeNull()
})

test('a linha da tabela diz o nome inteiro', async () => {
  openData(server, { treated: treatedOf([notas()]) }, `${LIST}/catalog?layer=silver&folder=sankhya`)
  expect(await (await page()).findByText('silver.sankhya__notas')).toBeTruthy()
})

test('o Bronze mostra só as pastas das fontes', async () => {
  openData(server, { tables: [lakeTable()] }, `${LIST}/catalog?layer=bronze`)
  expect(await rowsOf('Bronze')).toEqual(['Sankhya'])
  const main = await page()
  expect(main.queryByRole('link', { name: 'Notas e pedidos' })).toBeNull()
  expect(main.queryByRole('button', { name: 'Nova pasta' })).toBeNull()
  fireEvent.click(main.getByRole('link', { name: 'Sankhya' }))
  expect(await main.findByText('Matriz · Lake · 1 tabela')).toBeTruthy()
  expect(main.getByRole('link', { name: 'Notas e pedidos' })).toBeTruthy()
})

test('a pasta no endereço: o caminho tem um link em cada passo acima', async () => {
  openData(server, { treated: FOLDERS }, `${LIST}/catalog?layer=silver&folder=vendas__norte`)
  const main = await page()
  const path = within(await main.findByRole('navigation', { name: /breadcrumb|caminho/i }))
  expect(await main.findByRole('heading', { level: 1, name: 'norte' })).toBeTruthy()
  expect(
    path
      .getAllByRole('link')
      .filter((link) => link.hasAttribute('href'))
      .map((link) => [link.textContent, link.getAttribute('href')]),
  ).toEqual([
    ['Dados', LIST],
    ['Prata', `${LIST}/catalog?layer=silver`],
    ['vendas', `${LIST}/catalog?layer=silver&folder=vendas`],
  ])
})

test.each([
  ['silver', 'Prata'],
  ['gold', 'Ouro'],
] as const)('a pasta vazia diz como encher: %s', async (lake, name) => {
  openData(server, { made: { [lake]: ['vendas'] } }, `${LIST}/catalog?layer=${lake}&folder=vendas`)
  const main = await page()
  expect(await main.findByText('Pasta vazia')).toBeTruthy()
  expect(
    main.getByText(`Mova uma tabela de ${name} para cá. O nome dela passa a começar com vendas__.`),
  ).toBeTruthy()
})

test('uma pasta que não existe volta à camada', async () => {
  openData(server, { treated: FOLDERS }, `${LIST}/catalog?layer=silver&folder=nada`)
  const main = await page()
  expect(await main.findByText('Esta pasta não existe ou você não a vê.')).toBeTruthy()
  expect(main.getByRole('link', { name: 'Voltar para Prata' }).getAttribute('href')).toBe(
    `${LIST}/catalog?layer=silver`,
  )
  expect(main.queryByText('Pasta vazia')).toBeNull()
  expect(screen.queryByText('Voltar ao início')).toBeNull()
})

test.each([
  [
    '?layer=bronze',
    'Não deu para ler o catálogo agora. Nada foi apagado. Tente de novo em instantes.',
  ],
  [
    '?layer=silver',
    'Não deu para ler o catálogo agora. Nada foi apagado. Tente de novo em instantes.',
  ],
])('as pastas que não carregam oferecem Tentar de novo: %s', async (search, sentence) => {
  let fail = true
  openData(
    server,
    { foldersAnswer: () => (fail ? refusal('DATABASE_UNAVAILABLE') : undefined) },
    `${LIST}/catalog${search}`,
  )
  const main = await page()
  const retry = await main.findByRole('button', { name: 'Tentar de novo' })
  expect(main.getByRole('alert').textContent).toBe(sentence)
  fail = false
  fireEvent.click(retry)
  await waitFor(() => expect(main.queryByRole('button', { name: 'Tentar de novo' })).toBeNull())
})

test('quem não lê a camada vê a frase do papel também no endereço de uma pasta', async () => {
  openData(server, {}, `${LIST}/catalog?layer=silver&folder=vendas`, 'member')
  expect(
    await (await page()).findByText(
      'Seu papel ainda não lê nenhuma tabela. Peça a quem administra a empresa.',
    ),
  ).toBeTruthy()
})
