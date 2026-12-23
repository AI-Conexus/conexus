import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import { notas, venda } from '../../treatment/test-hub.tsx'
import { LIST, lakeRun, lakeTable, openData, treatedOf } from '../test-hub.tsx'

// The tree of Dados in the frame's list (Requisito 1), drawn as prototype p1 (#2265 U4, criteria 11 and 12).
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

/** The tree's lines in document order: the way back, the search, the group's title, each item. */
function linesOf(nav: Awaited<ReturnType<typeof tree>>) {
  const root = nav.getByRole('link', { name: 'Lugares de Dados' }).closest('nav')
  return [
    ...(root?.querySelectorAll<HTMLElement>(
      'a[href$="/data"], input, [data-slot=sidebar-group-label], [data-slot=sidebar-menu-button]',
    ) ?? []),
  ].map((line) => (line instanceof HTMLInputElement ? line.placeholder : line.textContent?.trim()))
}

test('a árvore na ordem do protótipo: Lugares de Dados, a busca, Camadas com Bronze, Prata, Ouro e Apps, e Nova pasta no pé (critério 11)', async () => {
  openData(
    server,
    { tables: [lakeTable()], treated: treatedOf([notas(), venda()]) },
    `${LIST}/catalog`,
  )
  const nav = await tree()
  await nav.findByRole('link', { name: /^Ouro\b.*1$/ })
  expect(linesOf(nav)).toEqual([
    'Lugares de Dados',
    'Buscar nos dados',
    'Camadas',
    'Bronze 1',
    'Prata 1',
    'Ouro 1',
    'Apps 0',
    'Nova pasta',
  ])
  expect(nav.getByRole('group', { name: 'Camadas' })).toBeTruthy()
  expect(nav.getByRole('button', { name: 'Nova pasta' }).hasAttribute('disabled')).toBe(false)
})

test('a árvore: o membro vê as camadas e não vê Apps, e Nova pasta fica desligada com quem pode (critério 11)', async () => {
  openData(server, {}, `${LIST}/catalog?layer=silver`, 'member')
  const nav = await tree()
  expect(await nav.findByRole('link', { name: /^Ouro/ })).toBeTruthy()
  expect(await nav.findByRole('link', { name: 'Bronze 0' })).toBeTruthy()
  expect(nav.queryByRole('link', { name: /^Apps/ })).toBeNull()
  const make = nav.getByRole('button', { name: 'Nova pasta' })
  expect(make.hasAttribute('disabled')).toBe(true)
  expect(make.getAttribute('aria-describedby')).toBeTruthy()
  expect(document.getElementById(make.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
    'Só quem gere os acessos dos dados cria pastas.',
  )
})

test('a árvore: Nova pasta no pé cria na camada aberta (critério 11)', async () => {
  openData(server, { treated: treatedOf([notas(), venda()]) }, `${LIST}/catalog?layer=gold`)
  const nav = await tree()
  fireEvent.click(await nav.findByRole('button', { name: 'Nova pasta' }))
  const dialog = await screen.findByRole('dialog', { name: 'Nova pasta' })
  expect(within(dialog).getByText('Em Ouro. A pasta entra no nome das tabelas dela.')).toBeTruthy()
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
  expect(await nav.findByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
  expect(nav.queryByRole('link', { name: 'Bronze 0' })).toBeNull()
})

/** One app that keeps two tables, so Apps is a layer the person can open. */
function oneApp() {
  return {
    apps: [
      {
        project: { id: 'a'.repeat(32), name: 'Arquivo' },
        tables: { kind: 'COUNTED' as const, count: 2 },
      },
    ],
  }
}

async function currentGroups(path: string) {
  openData(server, { appTables: oneApp }, path)
  const nav = await tree()
  async function current(name: string) {
    return (await nav.findByRole('link', { name })).getAttribute('aria-current')
  }
  return [
    await current('Bronze 0'),
    await current('Prata 0'),
    await current('Ouro 0'),
    await current('Apps 2'),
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

test('a seta de uma camada abre e fecha só o seu ramo, sem mudar o endereço (critério 12)', async () => {
  const history = openData(
    server,
    { tables: [lakeTable()], treated: VENDAS },
    `${LIST}/catalog?layer=silver`,
  )
  const nav = await tree()
  const before = history.location.href
  const bronze = await nav.findByRole('button', { name: 'Abrir ou fechar Bronze' })
  const silver = nav.getByRole('button', { name: 'Abrir ou fechar Prata' })
  expect([bronze, silver].map((one) => one.getAttribute('aria-expanded'))).toEqual([
    'false',
    'true',
  ])
  fireEvent.click(bronze)
  expect(await nav.findByRole('link', { name: /^Sankhya/ })).toBeTruthy()
  expect(silver.getAttribute('aria-expanded')).toBe('true')
  fireEvent.click(silver)
  await waitFor(() => expect(nav.queryByRole('link', { name: /^vendas/ })).toBeNull())
  expect(nav.getByRole('link', { name: /^Sankhya/ })).toBeTruthy()
  expect(history.location.href).toBe(before)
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
  fireEvent.click(nav.getByRole('button', { name: 'Abrir ou fechar Ouro' }))
  expect(await hrefOf('venda')).toBe(`${LIST}/gold/venda`)
  fireEvent.click(nav.getByRole('button', { name: 'Abrir ou fechar Bronze' }))
  fireEvent.click(await nav.findByRole('button', { name: 'Abrir ou fechar Sankhya' }))
  expect(await hrefOf('notas')).toBe(`${LIST}/bronze/${lakeTable().name}`)
})

test('na página de uma tabela o ramo dela abre e ela é o lugar atual', async () => {
  openData(server, { treated: VENDAS }, `${LIST}/silver/vendas__norte__metas`)
  const nav = await tree()
  const leaf = await nav.findByRole('link', { name: /^metas/ })
  expect(leaf.getAttribute('aria-current')).toBe('page')
})

function search(nav: Awaited<ReturnType<typeof tree>>, text: string) {
  fireEvent.change(nav.getByRole('searchbox', { name: 'Buscar nos dados' }), {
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
  openData(server, { treated: VENDAS }, `${LIST}/catalog?layer=silver`)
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

test('a árvore: sem app nenhum, Apps diz 0 apagado, sem seta nem linha vazia', async () => {
  openData(server, { appTables: () => ({ apps: [] }) }, `${LIST}/catalog`)
  const nav = await tree()
  const apps = await nav.findByRole('link', { name: 'Apps 0' })
  expect(apps.getAttribute('aria-disabled')).toBe('true')
  expect(apps.getAttribute('href')).toBeNull()
  expect(nav.queryByRole('button', { name: 'Abrir ou fechar Apps' })).toBeNull()
})

test('a árvore: com apps, Apps conta as tabelas e a seta abre os apps, como uma camada', async () => {
  openData(
    server,
    {
      appTables: () => ({
        apps: [
          {
            project: { id: 'a'.repeat(32), name: 'Arquivo' },
            tables: { kind: 'COUNTED', count: 3 },
          },
        ],
      }),
    },
    `${LIST}/catalog`,
  )
  const nav = await tree()
  const apps = await nav.findByRole('link', { name: 'Apps 3' })
  expect(apps.getAttribute('href')).toBe(`${LIST}/catalog?layer=apps`)
  const arrow = nav.getByRole('button', { name: 'Abrir ou fechar Apps' })
  expect(arrow.getAttribute('aria-expanded')).toBe('false')
  expect(nav.queryByRole('link', { name: /Arquivo/ })).toBeNull()
  fireEvent.click(arrow)
  const app = await nav.findByRole('link', { name: /Arquivo/ })
  expect(app.getAttribute('href')).toContain(`/projects/${'a'.repeat(32)}/data`)
})

test('a árvore: com um app que não respondeu, Apps não diz contagem nenhuma', async () => {
  openData(
    server,
    {
      appTables: () => ({
        apps: [
          { project: { id: 'a'.repeat(32), name: 'Arquivo' }, tables: { kind: 'UNAVAILABLE' } },
        ],
      }),
    },
    `${LIST}/catalog`,
  )
  const nav = await tree()
  await nav.findByRole('button', { name: 'Abrir ou fechar Apps' })
  expect(nav.getByRole('link', { name: /^Apps/ }).textContent).toBe('Apps ')
})
