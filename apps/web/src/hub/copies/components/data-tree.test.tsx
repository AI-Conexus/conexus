import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { notas, venda } from '../../treatment/test-hub.tsx'
import { connection, LIST, lakeRun, lakeTable, openData, treatedOf } from '../test-hub.tsx'
import { CATALOG } from '../test-sources.ts'

// The tree of Dados in the frame's list (Requisito 1).
const server = hubServer()

async function tree() {
  return within(await screen.findByRole('navigation', { name: 'Dados' }))
}

test('a árvore: no lugar Dados ela está na lista da barra', async () => {
  openData(server, {}, `${LIST}/catalog?layer=bronze`)
  const nav = await tree()
  expect(nav.getByRole('link', { name: /^Ouro/ })).toBeTruthy()
})

test('a árvore: fora de Dados, ela não aparece', async () => {
  openData(server, {}, `/${COMPANY.nickname}`)
  expect(await screen.findByRole('link', { name: 'Início' })).toBeTruthy()
  expect(screen.queryByRole('navigation', { name: 'Dados' })).toBeNull()
})

test('a árvore: o membro em Dados vê Bronze sem tabela do papel e não vê Apps', async () => {
  openData(server, {}, `${LIST}/catalog?layer=apps`, 'member')
  const nav = await tree()
  expect(await nav.findByRole('link', { name: /^Ouro/ })).toBeTruthy()
  expect(nav.getByRole('link', { name: /^Prata/ })).toBeTruthy()
  expect(await nav.findByRole('link', { name: 'Bronze 0' })).toBeTruthy()
  expect(await nav.findByText('Seu papel ainda não lê nenhuma tabela.')).toBeTruthy()
  expect(nav.queryByRole('link', { name: /^Apps/ })).toBeNull()
})

test('a árvore: Bronze 0, Prata, Ouro, Apps, e nenhuma tabela nem sistema aberto', async () => {
  openData(server, { connections: [connection()] }, `${LIST}/catalog?layer=bronze`)
  const nav = await tree()
  expect(await nav.findByRole('link', { name: /^Ouro/ })).toBeTruthy()
  expect(nav.getByRole('link', { name: /^Prata/ })).toBeTruthy()
  expect(await nav.findByRole('link', { name: 'Bronze 0' })).toBeTruthy()
  expect(nav.getByRole('link', { name: /^Apps/ })).toBeTruthy()
  expect(
    await nav.findByText('Nenhuma tabela copiada. Escolha o que copiar na página da ligação.'),
  ).toBeTruthy()
  expect(nav.queryByRole('button', { name: /^Sankhya/ })).toBeNull()
})

test('a árvore: cada camada diz quantas tabelas tem, e nenhuma mostra zero antes de a leitura chegar', async () => {
  openData(
    server,
    { tables: [lakeTable()], treated: treatedOf([notas(), venda()]) },
    `${LIST}/catalog`,
  )
  const nav = await tree()
  expect(nav.queryByRole('link', { name: /^Prata\b.*0$/ })).toBeNull()
  expect(await nav.findByRole('link', { name: /^Bronze\b.*1$/ })).toBeTruthy()
  expect(await nav.findByRole('link', { name: /^Prata\b.*1$/ })).toBeTruthy()
  expect(await nav.findByRole('link', { name: /^Ouro\b.*1$/ })).toBeTruthy()
})

test('a árvore: Bronze não mostra 0 quando a leitura do lake falha', async () => {
  openData(
    server,
    {
      lakeAnswer: () => HttpResponse.json({}, { status: 500 }),
      treated: treatedOf([notas(), venda()]),
    },
    `${LIST}/catalog`,
  )
  const nav = await tree()
  expect(await nav.findByRole('link', { name: /^Ouro\b.*1$/ })).toBeTruthy()
  expect(nav.queryByRole('link', { name: 'Bronze 0' })).toBeNull()
})

async function currentGroups(path: string) {
  openData(server, {}, path)
  const nav = await tree()
  async function current(name: string) {
    return (await nav.findByRole('link', { name })).getAttribute('aria-current')
  }
  return [
    await current('Bronze 0'),
    await current('Prata 0'),
    await current('Ouro 0'),
    await current('Apps'),
  ]
}

test('a árvore: Bronze é o lugar atual na camada copiada e só nela', async () => {
  expect(await currentGroups(`${LIST}/catalog?layer=bronze`)).toEqual(['page', null, null, null])
})

test('a árvore: Prata é o lugar atual em ?layer=treated', async () => {
  expect(await currentGroups(`${LIST}/catalog?layer=silver`)).toEqual([null, 'page', null, null])
})

test('a árvore: Ouro é o lugar atual em ?layer=business', async () => {
  expect(await currentGroups(`${LIST}/catalog?layer=gold`)).toEqual([null, null, 'page', null])
})

test('a árvore: Apps é o lugar atual em ?layer=apps', async () => {
  expect(await currentGroups(`${LIST}/catalog?layer=apps`)).toEqual([null, null, null, 'page'])
})

test('a árvore: carregando, três esqueletos', async () => {
  let arrive: () => void = () => undefined
  const held = new Promise<void>((resolve) => {
    arrive = resolve
  })
  openData(server, {}, `${LIST}/catalog?layer=bronze`)
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/connections`, async () => {
      await held
      return HttpResponse.json({ connectors: CATALOG, connections: [], mayManage: true })
    }),
  )
  const nav = await tree()
  const status = nav.getByRole('status')
  expect(status.textContent).toBe('Carregando')
  expect(document.querySelectorAll('nav [data-slot="skeleton"]')).toHaveLength(3)
  arrive()
  expect(await nav.findByText('Nenhum sistema ligado ainda')).toBeTruthy()
})

test('a árvore: a falha das conexões e Tentar de novo', async () => {
  let fail = true
  openData(
    server,
    { answer: () => (fail ? refusal('DATABASE_UNAVAILABLE') : undefined) },
    `${LIST}/catalog?layer=bronze`,
  )
  const nav = await tree()
  const alert = await nav.findByRole('alert')
  expect(alert.textContent).toBe(
    'Não deu para ler o catálogo agora. Nada foi apagado. Tente de novo em instantes.',
  )
  fail = false
  fireEvent.click(nav.getByRole('button', { name: 'Tentar de novo' }))
  expect(
    await nav.findByText('Nenhuma tabela copiada. Escolha o que copiar na página da ligação.'),
  ).toBeTruthy()
})

test('a árvore: sem sistema, Bronze 0 e a frase', async () => {
  openData(server, { connections: [] }, `${LIST}/catalog?layer=bronze`)
  const nav = await tree()
  expect(await nav.findByRole('link', { name: 'Bronze 0' })).toBeTruthy()
  expect(await nav.findByText('Nenhum sistema ligado ainda')).toBeTruthy()
})

const VENDAS = treatedOf([
  notas({ name: 'vendas__pedidos' }),
  notas({ name: 'vendas__norte__metas' }),
  venda(),
])

test('as pastas aparecem na árvore e a da página abre sozinha', async () => {
  openData(server, { treated: VENDAS }, `${LIST}/catalog?layer=silver&folder=vendas__norte`)
  const nav = await tree()
  const norte = await nav.findByRole('link', { name: /^norte/ })
  expect(norte.getAttribute('aria-current')).toBe('page')
  expect(
    nav.getByRole('button', { name: 'Abrir ou fechar vendas' }).getAttribute('aria-expanded'),
  ).toBe('true')
  expect(nav.getByRole('link', { name: /^vendas/ }).getAttribute('aria-current')).toBeNull()
  expect(nav.getByRole('link', { name: /^Prata/ }).getAttribute('aria-current')).toBeNull()
})

test('a seta abre e fecha o ramo sem sair da página', async () => {
  openData(server, { treated: VENDAS }, `${LIST}/catalog?layer=silver`)
  const nav = await tree()
  const arrow = await nav.findByRole('button', { name: 'Abrir ou fechar vendas' })
  expect(arrow.getAttribute('aria-expanded')).toBe('false')
  expect(nav.queryByRole('link', { name: /^norte/ })).toBeNull()
  fireEvent.click(arrow)
  expect(await nav.findByRole('link', { name: /^norte/ })).toBeTruthy()
  expect(nav.getByRole('link', { name: /^Prata/ }).getAttribute('aria-current')).toBe('page')
  fireEvent.click(arrow)
  await waitFor(() => expect(nav.queryByRole('link', { name: /^norte/ })).toBeNull())
})

test('no Bronze a pasta é o conector', async () => {
  openData(server, { tables: [lakeTable()] }, `${LIST}/catalog?layer=bronze`)
  const nav = await tree()
  const folder = await nav.findByRole('link', { name: /^Sankhya/ })
  expect(folder.getAttribute('href')).toBe(`${LIST}/catalog?layer=bronze&folder=sankhya`)
  expect(folder.querySelector('img')).toBeTruthy()
  expect(screen.queryByText('sankhya')).toBeNull()
})

test('as tabelas são folhas da árvore, cada uma um link para a sua página', async () => {
  openData(
    server,
    { tables: [lakeTable()], treated: VENDAS },
    `${LIST}/catalog?layer=silver&folder=vendas__norte`,
  )
  const nav = await tree()
  async function hrefOf(name: string) {
    return (await nav.findByRole('link', { name })).getAttribute('href')
  }
  expect(await hrefOf('metas')).toBe(`${LIST}/silver/vendas__norte__metas`)
  expect(await hrefOf('pedidos')).toBe(`${LIST}/silver/vendas__pedidos`)
  expect(await hrefOf('venda')).toBe(`${LIST}/gold/venda`)
  fireEvent.click(nav.getByRole('button', { name: 'Abrir ou fechar Sankhya' }))
  expect(await hrefOf('notas')).toBe(`${LIST}/bronze/${lakeTable().name}`)
})

test('na página de uma tabela o ramo dela abre e ela é o lugar atual', async () => {
  openData(server, { treated: VENDAS }, `${LIST}/silver/vendas__norte__metas`)
  const nav = await tree()
  const leaf = await nav.findByRole('link', { name: /^metas/ })
  expect(leaf.getAttribute('aria-current')).toBe('page')
})

function search(nav: Awaited<ReturnType<typeof tree>>, text: string) {
  fireEvent.change(nav.getByRole('searchbox', { name: 'Buscar no catálogo' }), {
    target: { value: text },
  })
}

test('a busca filtra pastas e tabelas pelo nome, e limpa devolve a árvore', async () => {
  openData(server, { tables: [lakeTable()], treated: VENDAS }, `${LIST}/catalog?layer=bronze`)
  const nav = await tree()
  await nav.findByRole('link', { name: /^Sankhya/ })
  search(nav, 'NORTE')
  const found = within(await nav.findByRole('list', { name: 'Resultados da busca' }))
  await waitFor(() =>
    expect(found.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Prata › vendas › norte',
      'silver.vendas__norte__metas',
    ]),
  )
  expect(nav.queryByRole('link', { name: /^Bronze.*1$/ })).toBeNull()
  search(nav, 'sankhya')
  expect(found.getAllByRole('link').map((link) => link.textContent)).toEqual([
    'Bronze › Sankhya',
    'bronze.sankhya__notas',
  ])
  search(nav, '')
  expect(nav.getByRole('link', { name: /^Bronze.*1$/ })).toBeTruthy()
})

test('a busca sem resultado diz que nada tem esse nome', async () => {
  openData(server, { treated: VENDAS }, `${LIST}/catalog?layer=bronze`)
  const nav = await tree()
  await nav.findByRole('link', { name: /^vendas/ })
  search(nav, 'xyz')
  expect(await nav.findByText('Nenhuma pasta ou tabela com “xyz”.')).toBeTruthy()
})

test('a árvore: "Lugares de Dados" volta à lista de lugares, e a pasta do Bronze traz a contagem', async () => {
  openData(server, { tables: [lakeTable()] }, `${LIST}/catalog?layer=bronze`)
  const nav = await tree()
  expect(nav.getByRole('link', { name: 'Lugares de Dados' }).getAttribute('href')).toBe(LIST)
  const folder = await nav.findByRole('link', { name: /^Sankhya/ })
  expect(folder.textContent).toContain('1')
})

test('a árvore: a camada com uma tabela caída leva o sinal do seu estado', async () => {
  const lastRun = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_UNREACHABLE',
    failedTable: null,
    system: null,
  })
  openData(server, { tables: [lakeTable({ lastRun })] }, `${LIST}/catalog?layer=bronze`)
  const nav = await tree()
  expect(await nav.findByRole('img', { name: /^1 caiu às / })).toBeTruthy()
})
