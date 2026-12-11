import type { ReadAnswer } from '@conexus/hub-api'
import { FAILURES } from '@conexus/hub-api'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { dayAndHour } from '../../../platform/dates.ts'
import { COMPANY } from '../../../platform/fixtures.ts'
import { sentenceOfCode } from '../../../platform/hub.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { EXPLORER, NOTAS, openExplorer, rows, VENDA, VENDEDORES } from '../test-hub.tsx'

const server = hubServer()
const ON_NOTAS = `${EXPLORER}?table=${NOTAS.table}`
const COPIED = `Atualizada ${dayAndHour('2026-11-02T13:02:00.000Z')}`
const NOT_IN_CATALOG = 'Não há tabela com esse nome no lake que você lê.'
const START = 'select * from bronze.sankhya__notas limit 200'

async function main() {
  await screen.findByRole('heading', { name: 'Explorer', level: 1 })
  return within(screen.getByRole('main'))
}

type Page = Awaited<ReturnType<typeof main>>

async function list(page: Page) {
  return within(await page.findByRole('navigation', { name: 'Explorer' }))
}

async function run(page: Page, sql: string) {
  fireEvent.change(await page.findByRole('textbox', { name: 'Consulta' }), {
    target: { value: sql },
  })
  fireEvent.click(page.getByRole('button', { name: 'Consultar' }))
}

test('as portas: Dados mostra o link Explorer a um membro, e ele abre o Explorer', async () => {
  const { history } = openExplorer(server, { role: 'member' }, `/companies/${COMPANY.id}/data`)
  const link = await screen.findByRole('link', { name: 'Explorer' })
  expect(link.getAttribute('href')).toBe(EXPLORER)
  fireEvent.click(link)
  const page = await main()
  expect(
    await page.findByText('Escolha uma tabela à esquerda ou escreva uma consulta.'),
  ).toBeTruthy()
  expect(history.location.pathname).toBe(EXPLORER)
})

test('a lista: as tabelas do catálogo sob Bronze, Prata e Ouro, e a busca por rótulo e nome', async () => {
  openExplorer(server)
  const tables = await list(await main())
  expect(tables.getAllByRole('button').map((one) => one.textContent)).toEqual([
    'Bronze (2)',
    'Prata (0)',
    'Ouro (1)',
  ])
  expect(tables.getAllByRole('link').map((one) => one.textContent)).toEqual([
    NOTAS.label,
    VENDEDORES.label,
    VENDA.label,
  ])
  const search = tables.getByRole('searchbox', { name: 'Buscar tabela' })
  fireEvent.change(search, { target: { value: 'pedidos' } })
  expect(tables.getAllByRole('link').map((one) => one.textContent)).toEqual([NOTAS.label])
  fireEvent.change(search, { target: { value: 'gold.venda' } })
  expect(tables.getAllByRole('link').map((one) => one.textContent)).toEqual([VENDA.label])
})

test('as primeiras linhas: escolher uma tabela lê TABLE, com as colunas, a hora da cópia e o SQL de partida', async () => {
  const { asked, history } = openExplorer(server)
  const page = await main()
  fireEvent.click((await list(page)).getByRole('link', { name: NOTAS.label }))
  const table = within(await page.findByRole('table', { name: NOTAS.label }))
  expect(table.getAllByRole('columnheader').map((one) => one.textContent)).toEqual([
    'apelido',
    'total',
  ])
  expect(table.getAllByRole('cell').map((one) => one.textContent)).toEqual([
    'Ana',
    '10.5',
    'Bia',
    '',
  ])
  // The name a query writes, under the title.
  expect(page.getByText(NOTAS.table, { exact: true })).toBeTruthy()
  expect(page.getByText(COPIED)).toBeTruthy()
  expect(page.queryByText('Mostrando as primeiras 200 linhas')).toBeNull()
  expect(page.getByRole('textbox', { name: 'Consulta' })).toHaveProperty('value', START)
  expect(asked).toEqual([{ kind: 'TABLE', table: NOTAS.table }])
  expect(history.location.search).toContain(NOTAS.table)
})

test('as primeiras linhas cortadas dizem que são as primeiras 200', async () => {
  openExplorer(server, { read: () => rows({ more: true }) }, ON_NOTAS)
  expect(await (await main()).findByText('Mostrando as primeiras 200 linhas')).toBeTruthy()
})

test('a consulta: lê QUERY com o texto escrito e mostra as linhas, a contagem, o tempo e a hora', async () => {
  const { asked } = openExplorer(server, { read: () => rows({ more: true }) })
  const page = await main()
  const button = await page.findByRole('button', { name: 'Consultar' })
  expect(button).toHaveProperty('disabled', true)
  await run(page, 'select 1')
  expect(await page.findByText(new RegExp(`^2 linhas · em \\d+,\\d s · ${COPIED}$`))).toBeTruthy()
  expect(page.getByRole('table', { name: 'Consulta' })).toBeTruthy()
  expect(page.getByText('Mostrando as primeiras 200 linhas')).toBeTruthy()
  expect(asked).toEqual([{ kind: 'QUERY', sql: 'select 1' }])
})

test('a consulta sem hora de cópia e sem linhas diz as duas coisas', async () => {
  openExplorer(server, { read: () => rows({ rows: [], copiedAt: null }) })
  const page = await main()
  await run(page, 'select 1 where false')
  expect(
    await page.findByText(/^0 linhas · em \d+,\d s · Hora da cópia desconhecida$/),
  ).toBeTruthy()
  expect(page.getByText('A consulta não trouxe linhas.')).toBeTruthy()
  expect(page.queryByRole('table')).toBeNull()
})

test('enquanto a consulta roda o botão diz Consultando… e não aceita outra', async () => {
  const gate = Promise.withResolvers<ReadAnswer>()
  openExplorer(server, { read: () => gate.promise })
  const page = await main()
  await run(page, 'select 1')
  expect(await page.findByRole('button', { name: 'Consultando…' })).toHaveProperty('disabled', true)
  gate.resolve(rows())
  expect(await page.findByRole('button', { name: 'Consultar' })).toHaveProperty('disabled', false)
})

const OTHER = 'O Explorer não sabe mostrar esta resposta do lake.'
const NATIVE = { status: 500, code: null, message: 'segredo do sistema', body: 'segredo' }
const REFUSED: [ReadAnswer, string][] = [
  [{ kind: 'NOT_IN_CATALOG' }, NOT_IN_CATALOG],
  [
    { kind: 'QUERY_REFUSED', message: 'line 1:8: Column x cannot be resolved' },
    'O lake recusou a consulta: line 1:8: Column x cannot be resolved',
  ],
  [{ kind: 'DEADLINE' }, 'A consulta passou de 30 s e foi parada.'],
  [{ kind: 'BUSY', waitMs: null }, 'O lake está ocupado. Tente de novo em instantes.'],
  [{ kind: 'LAKE_NOT_READY' }, 'O lake da empresa ainda não está pronto para consultas.'],
  [{ kind: 'UNREACHABLE' }, 'Não foi possível falar com o lake agora.'],
  [{ kind: 'CATALOG_UNAVAILABLE' }, 'Não foi possível falar com o lake agora.'],
  [
    { kind: 'TABLE_UNAVAILABLE' },
    'Não foi possível guardar a leitura no Registro; nada foi mostrado.',
  ],
  [{ kind: 'NOT_GRANTED' }, OTHER],
  [{ kind: 'NOT_IN_ROLE' }, OTHER],
  [{ kind: 'CALLS_SPENT' }, OTHER],
  [{ kind: 'LIVE', at: '2026-11-02T13:02:00.000Z', value: 'segredo' }, OTHER],
  [{ kind: 'REFUSED', native: NATIVE }, OTHER],
  [{ kind: 'AUTH_REFUSED', native: NATIVE }, OTHER],
  [{ kind: 'TOKEN_EXPIRED', native: NATIVE }, OTHER],
  [{ kind: 'UNREADABLE', native: NATIVE }, OTHER],
]

for (const [answer, sentence] of REFUSED) {
  test(`as recusas: ${answer.kind} numa consulta mostra a sua frase e nada mais`, async () => {
    openExplorer(server, { read: () => answer })
    const page = await main()
    await run(page, 'select 1')
    expect((await page.findByRole('alert')).textContent).toBe(sentence)
    expect(page.queryByRole('table')).toBeNull()
    expect(page.queryByText(/segredo/)).toBeNull()
  })
}

test('as recusas: o prazo das primeiras linhas diz 10 s', async () => {
  openExplorer(server, { read: () => ({ kind: 'DEADLINE' }) }, ON_NOTAS)
  expect((await (await main()).findByRole('alert')).textContent).toBe(
    'As primeiras linhas passaram de 10 s e a leitura foi parada.',
  )
})

test('as recusas: um ?table fora do catálogo diz que não há a tabela, e nada é lido', async () => {
  const { asked } = openExplorer(server, {}, `${EXPLORER}?table=raw.sankhya__notas`)
  const page = await main()
  expect((await page.findByRole('alert')).textContent).toBe(NOT_IN_CATALOG)
  expect(page.queryByRole('table')).toBeNull()
  expect(asked).toEqual([])
})

const DOWN = sentenceOfCode('DATABASE_UNAVAILABLE')
function retry(page: Page) {
  return page.getByRole('button', { name: 'Tentar de novo' })
}

test('as recusas: o Hub sem banco no catálogo mostra a frase do Hub e lê de novo', async () => {
  let down = true
  openExplorer(server, { catalog: () => (down ? refusal('DATABASE_UNAVAILABLE') : undefined) })
  const page = await main()
  expect((await page.findByRole('alert')).textContent).toBe(DOWN)
  down = false
  fireEvent.click(retry(page))
  expect(await page.findByRole('navigation', { name: 'Explorer' })).toBeTruthy()
})

test('as recusas: o catálogo indisponível diz que não falou com o lake, com Tentar de novo', async () => {
  openExplorer(server, { catalog: () => HttpResponse.json({ kind: 'CATALOG_UNAVAILABLE' }) })
  const page = await main()
  expect((await page.findByRole('alert')).textContent).toBe(
    'Não foi possível falar com o lake agora.',
  )
  expect(retry(page)).toBeTruthy()
})

test('as recusas: o Hub sem banco nas primeiras linhas mostra a frase do Hub e lê de novo', async () => {
  let down = true
  openExplorer(server, { read: () => (down ? refusal('DATABASE_UNAVAILABLE') : rows()) }, ON_NOTAS)
  const page = await main()
  expect((await page.findByRole('alert')).textContent).toBe(DOWN)
  down = false
  fireEvent.click(retry(page))
  expect(await page.findByRole('table', { name: NOTAS.label })).toBeTruthy()
})

for (const code of ['DATABASE_UNAVAILABLE', 'LAKE_READS_EXCEEDED'] as const) {
  test(`as recusas: ${FAILURES[code].status} numa consulta mostra a frase do Hub, e Tentar de novo roda a mesma`, async () => {
    let failing = true
    const { asked } = openExplorer(server, { read: () => (failing ? refusal(code) : rows()) })
    const page = await main()
    await run(page, 'select 1')
    expect((await page.findByRole('alert')).textContent).toBe(sentenceOfCode(code))
    expect(page.getByRole('button', { name: 'Consultar' })).toHaveProperty('disabled', false)
    failing = false
    fireEvent.click(retry(page))
    expect(await page.findByRole('table', { name: 'Consulta' })).toBeTruthy()
    expect(asked.map((one) => one.kind === 'QUERY' && one.sql)).toEqual(['select 1', 'select 1'])
  })
}

test('Caio: vê só a tabela do grupo dele; pedir outra não mostra linha nem coluna', async () => {
  const { asked } = openExplorer(
    server,
    { role: 'member', tables: [NOTAS] },
    `${EXPLORER}?table=${VENDEDORES.table}`,
  )
  const page = await main()
  const tables = await list(page)
  expect(tables.getAllByRole('link').map((one) => one.textContent)).toEqual([NOTAS.label])
  expect(page.getByRole('alert').textContent).toBe(NOT_IN_CATALOG)
  expect(page.queryByRole('table')).toBeNull()
  expect(asked).toEqual([])
})

test('sem nenhuma tabela, o Explorer diz que a pessoa ainda não lê nenhuma', async () => {
  openExplorer(server, { role: 'member', tables: [] })
  expect(await (await main()).findByText('Você ainda não lê nenhuma tabela do lake.')).toBeTruthy()
})

test('trocar de tabela troca o SQL de partida e tira o resultado anterior', async () => {
  openExplorer(server, {}, ON_NOTAS)
  const page = await main()
  await run(page, 'select 1')
  await page.findByRole('table', { name: 'Consulta' })
  fireEvent.click((await list(page)).getByRole('link', { name: VENDEDORES.label }))
  await waitFor(() =>
    expect(page.getByRole('textbox', { name: 'Consulta' })).toHaveProperty(
      'value',
      `select * from ${VENDEDORES.table} limit 200`,
    ),
  )
  expect(page.queryByRole('table', { name: 'Consulta' })).toBeNull()
  // The second table's read ends here, not in the next test.
  expect(await page.findByRole('table', { name: VENDEDORES.label })).toBeTruthy()
})

test('uma consulta não lê de novo as primeiras linhas: cada leitura custa e fica no Registro', async () => {
  const { asked } = openExplorer(server, {}, ON_NOTAS)
  const page = await main()
  await page.findByRole('table', { name: NOTAS.label })
  await run(page, 'select 1')
  await page.findByRole('table', { name: 'Consulta' })
  expect(asked).toEqual([
    { kind: 'TABLE', table: NOTAS.table },
    { kind: 'QUERY', sql: 'select 1' },
  ])
})
