import type { ReadAnswer } from '@conexus/contracts'
import { FAILURES } from '@conexus/contracts'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { sentenceOfCode } from '../../../platform/hub.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { NOTAS_SQL, openQueries, QUERIES, rows, savedQuery } from '../test-hub.tsx'

const server = hubServer()

async function main() {
  await screen.findByRole('heading', { level: 1 })
  return within(screen.getByRole('main'))
}

type Page = Awaited<ReturnType<typeof main>>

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

function gutterText() {
  return document.querySelector('[data-slot=code-gutter]')?.textContent
}

test('a calha numera as linhas do texto, ao menos seis', async () => {
  openQueries(server)
  const page = await main()
  expect(gutterText()).toBe('123456')
  await write(page, Array.from({ length: 8 }, (_, at) => `select ${at}`).join('\n'))
  expect(gutterText()).toBe('12345678')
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
  const { asked } = openQueries(server, {}, `${QUERIES}?table=${NOTAS_SQL}`)
  const page = await main()
  expect(field(page)).toHaveProperty('value', `select * from ${NOTAS_SQL} limit 100`)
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
  expect(suggestions.map((one) => one.textContent)).toEqual([
    'Vendas de hoje por loja',
    'Pagamento',
  ])
  const [first] = suggestions
  if (first === undefined) throw new Error('no suggestion')
  fireEvent.click(first)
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

test('recentes: a lista é a do Hub, Rodar a relê com a nova no alto, e clicar numa põe o SQL no editor', async () => {
  const ran = [
    { id: '00000000-0000-4000-9000-000000000001', at: '2026-11-02T12:00:00Z', query: 'select 1' },
  ]
  openQueries(server, {
    read: (asked) => {
      if (asked.kind === 'QUERY')
        ran.unshift({
          id: '00000000-0000-4000-9000-000000000002',
          at: new Date().toISOString(),
          query: asked.sql,
        })
      return rows()
    },
    recent: () => ran,
  })
  const page = await main()
  const list = await screen.findByRole('list', { name: 'Recentes' })
  function texts() {
    return within(list)
      .getAllByRole('button')
      .map((one) => one.textContent)
  }
  await run(page, 'select 2')
  await waitFor(() => expect(texts()).toHaveLength(2))
  expect(texts()[0]).toMatch(/^select 2\d\d:\d\d$/)
  expect(texts()[1]).toMatch(/^select 1.*(há|ontem|anteontem)/)
  fireEvent.click(within(list).getByRole('button', { name: /^select 1/ }))
  expect(field(page)).toHaveProperty('value', 'select 1')
})

test('o exemplo do campo de consulta nomeia uma camada que existe', async () => {
  openQueries(server)
  const page = await main()
  const written = await page.findByRole<HTMLTextAreaElement>('textbox', { name: 'Consulta' })
  expect(written.placeholder).toBe('select … from silver.tabela')
})
