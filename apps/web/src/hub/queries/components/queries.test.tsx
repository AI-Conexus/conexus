import type { ReadAnswer } from '@conexus/hub-api'
import { FAILURES } from '@conexus/hub-api'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http } from 'msw'
import { afterEach, expect, test, vi } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { sentenceOfCode } from '../../../platform/hub.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { NOTAS, openQueries, QUERIES, rows, savedQuery, VENDA, VENDEDORES } from '../test-hub.tsx'

const server = hubServer()

afterEach(() => {
  vi.restoreAllMocks()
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

async function write(page: Page, sql: string) {
  fireEvent.change(await page.findByRole('textbox', { name: 'Consulta' }), {
    target: { value: sql },
  })
}

async function run(page: Page, sql: string) {
  await write(page, sql)
  fireEvent.click(page.getByRole('button', { name: /^Rodar/ }))
}

test('as portas: Dados mostra Consultas a um membro, e ele abre a página em branco', async () => {
  const { history } = openQueries(server, { role: 'member' }, `/${COMPANY.nickname}/data`)
  const link = await screen.findByRole('link', { name: 'Consultas' })
  expect(link.getAttribute('href')).toBe(QUERIES)
  fireEvent.click(link)
  const page = await main()
  expect(await page.findByText('Rode uma consulta para ver o resultado aqui')).toBeTruthy()
  expect(page.getByRole('heading', { name: 'Nova consulta', level: 1 })).toBeTruthy()
  expect(history.location.pathname).toBe(QUERIES)
})

test('o painel: Salvas em Minhas e Da empresa, com quem salvou, e a volta a Lugares de Dados (critério 23)', async () => {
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
    'Vendas de hoje por lojaAna Lima, 10/12',
    'Minha para todosAna Lima, 10/12',
  ])
  const company = within(side.getByRole('list', { name: 'Da empresa' }))
  expect(company.getAllByRole('link').map((one) => one.textContent)).toEqual([
    'O que está acabandoMarina Dias, 10/12',
  ])
  expect(side.getByRole('link', { name: 'Lugares de Dados' }).getAttribute('href')).toBe(
    `/${COMPANY.nickname}/data`,
  )
  // Recentes is the server's (U9): this panel keeps its place and nothing of it in the browser.
  expect(side.queryByText('Recentes')).toBeNull()
})

test('o painel: só a consulta que é da pessoa traz Apagar, e a da empresa de outra não', async () => {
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

test('o painel: as tabelas por camada, e clicar numa escreve o nome onde o cursor está (critério 23)', async () => {
  openQueries(server)
  const page = await main()
  const side = await panel()
  fireEvent.click(side.getByRole('tab', { name: 'Tabelas' }))
  const bronze = within(await side.findByRole('list', { name: 'Bronze' }))
  expect(bronze.getAllByRole('button').map((one) => one.textContent)).toEqual([
    NOTAS.table,
    VENDEDORES.table,
  ])
  expect(
    within(side.getByRole('list', { name: 'Ouro' }))
      .getAllByRole('button')
      .map((one) => one.textContent),
  ).toEqual([VENDA.table])
  const text = field(page) as HTMLTextAreaElement
  fireEvent.change(text, { target: { value: 'select * from  limit 5' } })
  text.setSelectionRange('select * from '.length, 'select * from '.length)
  fireEvent.click(bronze.getByRole('button', { name: `Escrever ${NOTAS.table} na consulta` }))
  await waitFor(() => expect(text.value).toBe(`select * from ${NOTAS.table} limit 5`))
  expect(text.selectionStart).toBe(`select * from ${NOTAS.table}`.length)
})

test('as tabelas: a busca acha por rótulo e por nome, e quem lê só a sua tabela vê só ela', async () => {
  openQueries(server, { role: 'member', tables: [NOTAS] })
  const side = await panel()
  fireEvent.click(side.getByRole('tab', { name: 'Tabelas' }))
  expect(
    (await side.findAllByRole('button', { name: /^Escrever/ })).map((one) => one.textContent),
  ).toEqual([NOTAS.table])
  fireEvent.change(side.getByRole('searchbox', { name: 'Buscar tabela' }), {
    target: { value: 'pedidos' },
  })
  expect(side.getAllByRole('button', { name: /^Escrever/ })).toHaveLength(1)
  fireEvent.change(side.getByRole('searchbox', { name: 'Buscar tabela' }), {
    target: { value: 'nada' },
  })
  expect(side.queryByRole('button', { name: /^Escrever/ })).toBeNull()
})

test('sem nenhuma tabela, as Tabelas dizem que a pessoa ainda não lê nenhuma', async () => {
  openQueries(server, { role: 'member', tables: [] })
  const side = await panel()
  fireEvent.click(side.getByRole('tab', { name: 'Tabelas' }))
  expect(await side.findByText('Você ainda não lê nenhuma tabela do lake.')).toBeTruthy()
})

test('rodar: o botão lê QUERY com o texto escrito e mostra a grade, o pé e a hora do dado (critério 24)', async () => {
  const { asked } = openQueries(server, { read: () => rows({ more: true }) })
  const page = await main()
  const button = await page.findByRole('button', { name: 'Rodar · 200 linhas' })
  expect(button).toHaveProperty('disabled', true)
  await run(page, 'select 1')
  const grid = within(await page.findByRole('grid', { name: 'Resultado' }))
  expect(grid.getAllByRole('columnheader').map((one) => one.textContent)).toEqual([
    'Linha',
    'apelidovarchar',
    'totaldouble',
  ])
  expect(page.getByText(/^2 linhas · \d+,\d s$/)).toBeTruthy()
  expect(page.getByText(/^Dado de há .+ · escrita às \d\d:\d\d$/)).toBeTruthy()
  expect(page.getByText('Mostrando as primeiras 200 linhas')).toBeTruthy()
  expect(asked).toEqual([{ kind: 'QUERY', sql: 'select 1' }])
})

test('rodar: Ctrl+Enter no texto roda a mesma consulta', async () => {
  const { asked } = openQueries(server)
  const page = await main()
  await write(page, 'select 2')
  fireEvent.keyDown(field(page), { key: 'Enter', ctrlKey: true })
  await page.findByRole('grid', { name: 'Resultado' })
  expect(asked).toEqual([{ kind: 'QUERY', sql: 'select 2' }])
  // Enter alone is a new line, not a run.
  fireEvent.keyDown(field(page), { key: 'Enter' })
  await new Promise((resolve) => setTimeout(resolve, 100))
  expect(asked).toHaveLength(1)
})

test('rodar sem hora de cópia diz que ela é desconhecida', async () => {
  openQueries(server, { read: () => rows({ copiedAt: null }) })
  const page = await main()
  await run(page, 'select 1')
  expect(await page.findByText('Hora da cópia desconhecida')).toBeTruthy()
})

test('rodar sem linhas diz que a consulta não trouxe linhas e não oferece guardar o resultado', async () => {
  openQueries(server, { read: () => rows({ rows: [] }) })
  const page = await main()
  await run(page, 'select 1 where false')
  expect(await page.findByText('A consulta não trouxe linhas.')).toBeTruthy()
  expect(page.queryByRole('grid')).toBeNull()
})

test('enquanto a consulta roda o botão diz Rodando… e não aceita outra', async () => {
  const gate = Promise.withResolvers<ReadAnswer>()
  openQueries(server, { read: () => gate.promise })
  const page = await main()
  await run(page, 'select 1')
  expect(await page.findByRole('button', { name: 'Rodando…' })).toHaveProperty('disabled', true)
  fireEvent.keyDown(field(page), { key: 'Enter', ctrlKey: true })
  gate.resolve(rows())
  expect(await page.findByRole('button', { name: /^Rodar/ })).toHaveProperty('disabled', false)
})

test('a calha numera as linhas do texto, ao menos seis', async () => {
  openQueries(server)
  const page = await main()
  const gutter = () => document.querySelector('[data-slot=code-gutter]')?.textContent
  expect(gutter()).toBe('123456')
  await write(page, Array.from({ length: 8 }, (_, at) => `select ${at}`).join('\n'))
  expect(gutter()).toBe('12345678')
})

const OTHER = 'As Consultas não sabem mostrar esta resposta do lake.'
const NATIVE = { status: 500, code: null, message: 'segredo do sistema', body: 'segredo' }
const REFUSED: [ReadAnswer, string][] = [
  [{ kind: 'NOT_IN_CATALOG' }, 'Não há tabela com esse nome no lake que você lê.'],
  [
    { kind: 'QUERY_REFUSED', message: 'line 1:8: Column x cannot be resolved' },
    'O lake recusou a consulta: line 1:8: Column x cannot be resolved',
  ],
  [{ kind: 'DEADLINE' }, 'A consulta passou de 30 s e foi parada.'],
  [{ kind: 'BUSY', waitMs: null }, 'O lake está ocupado. Tente de novo em instantes.'],
  [{ kind: 'LAKE_NOT_READY' }, 'O lake da empresa ainda não está pronto para consultas.'],
  [{ kind: 'UNREACHABLE' }, 'Não foi possível falar com o lake agora.'],
  [
    { kind: 'TABLE_UNAVAILABLE' },
    'Não foi possível guardar a leitura no Registro; nada foi mostrado.',
  ],
  [{ kind: 'NOT_GRANTED' }, OTHER],
  [{ kind: 'LIVE', at: '2026-11-02T13:02:00.000Z', value: 'segredo' }, OTHER],
  [{ kind: 'REFUSED', native: NATIVE }, OTHER],
  [{ kind: 'UNREADABLE', native: NATIVE }, OTHER],
]

for (const [answer, sentence] of REFUSED) {
  test(`as recusas: ${answer.kind} numa consulta mostra a sua frase e nada mais`, async () => {
    openQueries(server, { read: () => answer })
    const page = await main()
    await run(page, 'select 1')
    expect((await page.findByRole('alert')).textContent).toBe(sentence)
    expect(page.queryByRole('grid')).toBeNull()
    expect(page.queryByText(/segredo/)).toBeNull()
  })
}

const DOWN = sentenceOfCode('DATABASE_UNAVAILABLE')

for (const code of ['DATABASE_UNAVAILABLE', 'LAKE_READS_EXCEEDED'] as const) {
  test(`as recusas: ${FAILURES[code].status} numa consulta mostra a frase do Hub, e Tentar de novo roda a mesma`, async () => {
    let failing = true
    const { asked } = openQueries(server, { read: () => (failing ? refusal(code) : rows()) })
    const page = await main()
    await run(page, 'select 1')
    expect((await page.findByRole('alert')).textContent).toBe(
      code === 'DATABASE_UNAVAILABLE' ? DOWN : sentenceOfCode(code),
    )
    expect(page.getByRole('button', { name: /^Rodar/ })).toHaveProperty('disabled', false)
    failing = false
    fireEvent.click(page.getByRole('button', { name: 'Tentar de novo' }))
    expect(await page.findByRole('grid', { name: 'Resultado' })).toBeTruthy()
    expect(asked.map((one) => one.kind === 'QUERY' && one.sql)).toEqual(['select 1', 'select 1'])
  })
}

test('uma tabela no endereço começa o texto com as suas primeiras linhas, sem ler nada', async () => {
  const { asked } = openQueries(server, {}, `${QUERIES}?table=${NOTAS.table}`)
  const page = await main()
  expect(field(page)).toHaveProperty('value', `select * from ${NOTAS.table} limit 100`)
  expect(asked).toEqual([])
})

test('uma salva no endereço que a pessoa não lê mais abre a página em branco', async () => {
  openQueries(server, { saved: [] }, `${QUERIES}?saved=00000000-0000-4000-8000-000000000009`)
  const page = await main()
  expect(page.getByRole('heading', { name: 'Nova consulta', level: 1 })).toBeTruthy()
  expect(field(page)).toHaveProperty('value', '')
})

test('antes da primeira corrida, a página sugere as salvas', async () => {
  openQueries(server, {
    saved: [
      savedQuery({ name: 'Vendas de hoje por loja', at: 1 }),
      savedQuery({ name: 'Pagamento', at: 2 }),
    ],
  })
  const page = await main()
  const suggestions = await page.findAllByRole('link', {
    name: /^(Vendas de hoje por loja|Pagamento)$/,
  })
  expect(suggestions).toHaveLength(2)
  fireEvent.click(suggestions[0] as HTMLElement)
  expect(await page.findByText('Salva')).toBeTruthy()
})

test('a lista de salvas fora do ar não impede a página em branco de rodar', async () => {
  openQueries(server)
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/data/saved-queries`, () =>
      refusal('DATABASE_UNAVAILABLE'),
    ),
  )
  const page = await main()
  await run(page, 'select 1')
  expect(await page.findByRole('grid', { name: 'Resultado' })).toBeTruthy()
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
