import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { NOTAS_SQL, openQueries, savedQuery } from '../test-hub.tsx'

// The panel of Consultas: Salvas, Tabelas, and what it asks of the page beside it.
const server = hubServer()

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

async function main() {
  await screen.findByRole('heading', { level: 1 })
  return within(screen.getByRole('main'))
}

type Page = Awaited<ReturnType<typeof main>>

async function panel() {
  return within(await screen.findByRole('navigation', { name: 'Consultas e tabelas' }))
}

function field(page: Page) {
  return page.getByRole('textbox', { name: 'Consulta' })
}

function textarea(page: Page) {
  const editor = field(page)
  if (!(editor instanceof HTMLTextAreaElement)) throw new Error('the editor is not a textarea')
  return editor
}

test('o painel: a data de uma salva é relativa, "ontem" e "há 3 dias" (founder, 2026-12-17, I: B)', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-11T15:00:00Z'))
  openQueries(server, {
    saved: [
      savedQuery({ name: 'De ontem', at: 1, createdAt: '2026-12-10T12:00:00Z' }),
      savedQuery({ name: 'De há três dias', at: 2, createdAt: '2026-12-08T12:00:00Z' }),
    ],
  })
  const side = await panel()
  const mine = within(await side.findByRole('list', { name: 'Minhas' }))
  expect(mine.getAllByRole('link').map((one) => one.textContent)).toEqual([
    'De ontemAna Lima, ontem',
    'De há três diasAna Lima, há 3 dias',
  ])
})

test('o painel: Salvas em Minhas e Da empresa, com quem salvou, e a volta a Lugares de Dados (critério 23)', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-11T15:00:00Z'))
  openQueries(server, {
    saved: [
      savedQuery({ name: 'Vendas de hoje por loja', at: 1 }),
      savedQuery({
        name: 'O que está acabando',
        owner: 'Marina Dias',
        mine: false,
        shared: true,
        at: 2,
      }),
      savedQuery({ name: 'Minha para todos', shared: true, at: 3 }),
    ],
  })
  const side = await panel()
  const mine = within(await side.findByRole('list', { name: 'Minhas' }))
  expect(mine.getAllByRole('link').map((one) => one.textContent)).toEqual([
    'Vendas de hoje por lojaAna Lima, ontem',
    'Minha para todosAna Lima, ontem',
  ])
  const company = within(side.getByRole('list', { name: 'Da empresa' }))
  expect(company.getAllByRole('link').map((one) => one.textContent)).toEqual([
    'O que está acabandoMarina Dias, ontem',
  ])
  expect(side.getByRole('link', { name: 'Lugares de Dados' }).getAttribute('href')).toBe(
    `/${COMPANY.nickname}/data`,
  )
  // Recentes is the server's (U9): this panel keeps its place and nothing of it in the browser.
  expect(side.queryByText('Recentes')).toBeNull()
})

test('o painel: Apagar só vem na consulta que a pessoa salvou', async () => {
  openQueries(server, {
    saved: [
      savedQuery({ name: 'Minha', at: 1 }),
      savedQuery({ name: 'De outra', owner: 'Marina Dias', mine: false, shared: true, at: 2 }),
    ],
  })
  const side = await panel()
  expect(await side.findByRole('button', { name: 'Apagar Minha' })).toBeTruthy()
  expect(side.queryByRole('button', { name: 'Apagar De outra' })).toBeNull()
})

test('o painel: uma salva abre na página com o nome e Salva, sem rodar; + Nova volta ao branco', async () => {
  const { asked } = openQueries(server, {
    saved: [savedQuery({ name: 'Vendas de hoje por loja', sql: 'select loja from vendas' })],
  })
  const page = await main()
  fireEvent.click(await (await panel()).findByRole('link', { name: /Vendas de hoje por loja/ }))
  expect(
    await page.findByRole('heading', { name: 'Vendas de hoje por loja', level: 1 }),
  ).toBeTruthy()
  expect(page.getByText('Salva')).toBeTruthy()
  expect(field(page)).toHaveProperty('value', 'select loja from vendas')
  expect(asked).toEqual([])
  fireEvent.click(page.getByRole('link', { name: 'Nova' }))
  expect(await page.findByRole('heading', { name: 'Nova consulta', level: 1 })).toBeTruthy()
  expect(field(page)).toHaveProperty('value', '')
  expect(page.queryByText('Salva')).toBeNull()
})

/** Opens Bronze, then the Sankhya's folder, where the tree keeps the table. */
async function openSankhya(side: ReturnType<typeof within>) {
  fireEvent.click(side.getByRole('tab', { name: 'Tabelas' }))
  // The line opens its folders once the layer's folders are in, which is when its arrow shows.
  await side.findByRole('button', { name: 'Abrir ou fechar Bronze' })
  fireEvent.click(side.getByRole('button', { name: /^Bronze/ }))
  fireEvent.click(await side.findByRole('button', { name: /^sankhya/i }))
  return side.findByRole('button', { name: 'notas' })
}

test('o painel: Minhas e Da empresa só têm título enquanto as duas têm consulta', async () => {
  openQueries(server, {
    saved: [
      savedQuery({ name: 'Só minha', at: 1 }),
      savedQuery({ name: 'Da Marina', owner: 'Marina Dias', mine: false, shared: true, at: 2 }),
    ],
  })
  const side = await panel()
  expect(await side.findByRole('heading', { name: 'Minhas' })).toBeTruthy()
  expect(side.getByRole('heading', { name: 'Da empresa' })).toBeTruthy()
})

test('o painel: com só as consultas da própria pessoa, a lista não leva título de grupo', async () => {
  openQueries(server, { saved: [savedQuery({ name: 'Só minha', at: 1 })] })
  const side = await panel()
  expect(await side.findByRole('link', { name: /Só minha/ })).toBeTruthy()
  expect(side.queryByRole('heading', { name: 'Minhas' })).toBeNull()
  expect(side.queryByRole('heading', { name: 'Da empresa' })).toBeNull()
})

test('o painel: as tabelas são a árvore do catálogo, e clicar numa escreve o nome onde o cursor está (critério 23)', async () => {
  openQueries(server)
  const page = await main()
  const side = await panel()
  const leaf = await openSankhya(side)
  expect(leaf.getAttribute('title')).toBe(NOTAS_SQL)
  // No folder or layer takes the person away from the query.
  expect(side.queryByRole('link', { name: /Bronze|sankhya/ })).toBeNull()
  const text = textarea(page)
  fireEvent.change(text, { target: { value: 'select * from  limit 5' } })
  text.setSelectionRange('select * from '.length, 'select * from '.length)
  fireEvent.click(leaf)
  await waitFor(() => expect(text.value).toBe(`select * from ${NOTAS_SQL} limit 5`))
  expect(text.selectionStart).toBe(`select * from ${NOTAS_SQL}`.length)
})

test('as tabelas: a busca da árvore acha a tabela pelo nome inteiro e escreve o mesmo nome', async () => {
  openQueries(server)
  const page = await main()
  const side = await panel()
  fireEvent.click(side.getByRole('tab', { name: 'Tabelas' }))
  fireEvent.change(await side.findByRole('searchbox'), { target: { value: 'notas' } })
  const found = await side.findByRole('button', { name: NOTAS_SQL })
  fireEvent.click(found)
  await waitFor(() => expect(textarea(page).value).toBe(NOTAS_SQL))
})

test('a 390 px, "Tabelas e salvas" acima do editor abre o painel por cima', async () => {
  vi.spyOn(globalThis, 'matchMedia').mockImplementation((media: string) =>
    Object.assign(new EventTarget(), {
      matches: 390 <= Number(/max-width: (\d+)px/.exec(media)?.[1] ?? Number.NEGATIVE_INFINITY),
      media,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => true,
    }),
  )
  openQueries(server, { saved: [savedQuery({ name: 'Vendas de hoje por loja' })] })
  const page = await main()
  expect(screen.queryByRole('dialog', { name: 'Navegação' })).toBeNull()
  fireEvent.click(page.getByRole('button', { name: 'Tabelas e salvas' }))
  const drawer = within(await screen.findByRole('dialog', { name: 'Navegação' }))
  expect(await drawer.findByRole('link', { name: /Vendas de hoje por loja/ })).toBeTruthy()
  expect(drawer.getByRole('tab', { name: 'Tabelas' })).toBeTruthy()
})

test('a 390 px, escolher uma tabela escreve o nome e fecha a gaveta, para a pessoa ver onde caiu', async () => {
  vi.spyOn(globalThis, 'matchMedia').mockImplementation((media: string) =>
    Object.assign(new EventTarget(), {
      matches: 390 <= Number(/max-width: (\d+)px/.exec(media)?.[1] ?? Number.NEGATIVE_INFINITY),
      media,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => true,
    }),
  )
  openQueries(server)
  const page = await main()
  fireEvent.click(page.getByRole('button', { name: 'Tabelas e salvas' }))
  const drawer = within(await screen.findByRole('dialog', { name: 'Navegação' }))
  fireEvent.click(await openSankhya(drawer))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Navegação' })).toBeNull())
  expect(textarea(page).value).toBe(NOTAS_SQL)
})
