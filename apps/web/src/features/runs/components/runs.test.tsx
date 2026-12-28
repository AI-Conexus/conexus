import { ConnectionId, ConnectionList, DAY_HOURS, DataRun, listDataRuns } from '@conexus/contracts'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { assert, expect, test } from 'vitest'
import { COMPANY } from '../../../lib/fixtures.ts'
import { hubServer } from '../../../lib/test-hub.tsx'
import { openData } from '../../catalog/test-hub.tsx'
import { connectionOf, SANKHYA } from '../../connectors/utils/test-fixtures.ts'
import { dayOfRuns, FELL, ran, treated } from '../test-runs.ts'

// Execuções (#2195, critérios 4, 5, 6 e 15): a faixa, os filtros, o detalhe e uma pílula por estado.
const server = hubServer()
const PAGE = `/${COMPANY.nickname}/data/runs`

function open(runs: ReturnType<typeof dayOfRuns>, path = PAGE, role = 'owner') {
  server.use(http.get(`*/api/companies/${COMPANY.id}/data-runs`, () => HttpResponse.json(runs)))
  return openData(server, {}, path, role)
}

async function page() {
  await screen.findByRole('navigation', { name: 'Dados' })
  const main = within(screen.getByRole('main'))
  await main.findByRole('heading', { name: 'Execuções', level: 1 })
  // The heading shows while the day is still being read.
  await waitFor(() =>
    expect(main.queryByRole('status', { name: 'Carregando as execuções' })).toBeNull(),
  )
  return main
}

function detail() {
  return within(screen.getByRole('complementary', { name: 'Detalhe da execução' }))
}

test('faixa: a falha fica em "Precisa de você" e abre no detalhe, o resto de hoje embaixo', async () => {
  open(dayOfRuns([ran(), ran(FELL), treated()]))
  const main = await page()

  expect(main.getByRole('img', { name: /^3 execuções hoje\. 1 falha às/ })).toBeTruthy()
  expect(main.getByText('1 falhou.')).toBeTruthy()
  const needs = within(main.getByRole('table', { name: 'Precisa de você' }))
  expect(needs.getByText(/^Caiu em \d\d\/\d\d às/)).toBeTruthy()
  expect(
    within(main.getByRole('table', { name: 'O resto de hoje' })).getAllByRole('row'),
  ).toHaveLength(3)
  expect(detail().getByText(/^Cópia de hoje, às/)).toBeTruthy()
  expect(detail().getByRole('button', { name: 'Copiar de novo' })).toBeTruthy()
})

test('"Voltar" devolve o foco à linha que foi aberta', async () => {
  const history = open(dayOfRuns([ran(), ran(FELL), treated()]))
  const main = await page()

  const rows = within(main.getByRole('table', { name: 'O resto de hoje' })).getAllByRole('link')
  const row = rows[1]
  assert(row, 'the list has no second row')
  fireEvent.click(row)
  // The address changes before the list draws again.
  await waitFor(() => expect(row.getAttribute('aria-current')).toBe('page'))
  fireEvent.click(detail().getByRole('link', { name: 'Voltar' }))

  await waitFor(() => expect(document.activeElement).toBe(row))
})

test('sem falha, abre na mais nova', async () => {
  open(dayOfRuns([treated(), ran()]))
  const main = await page()

  expect(main.queryByRole('table', { name: 'Precisa de você' })).toBeNull()
  expect(detail().getByText(/^Tratamento de hoje, às/)).toBeTruthy()
  expect(detail().getByRole('link', { name: 'Abrir o tratamento' })).toBeTruthy()
})

test('filtros: estado, tipo e busca mudam a lista e o endereço, e a contagem bate', async () => {
  const history = open(dayOfRuns([ran(), ran(FELL), treated()]))
  const main = await page()

  expect(main.getByRole('button', { name: 'Todas 3' })).toBeTruthy()
  expect(main.getByRole('button', { name: 'Deram certo 2' })).toBeTruthy()
  fireEvent.click(main.getByRole('button', { name: 'Falharam 1' }))
  await waitFor(() => expect(history.location.search).toContain('status=failed'))
  // The address changes before the list draws again.
  await waitFor(() => expect(main.queryByRole('table', { name: 'O resto de hoje' })).toBeNull())

  fireEvent.click(await main.findByRole('button', { name: 'Todas 3' }))
  fireEvent.click(main.getByRole('button', { name: 'Tratamentos' }))
  await waitFor(() => expect(history.location.search).toContain('kind=treatment'))
  expect(await main.findByRole('button', { name: 'Todas 1' })).toBeTruthy()

  fireEvent.click(main.getByRole('button', { name: 'Cópias e tratamentos' }))
  fireEvent.change(main.getByRole('searchbox'), { target: { value: 'venda' } })
  await waitFor(() => expect(history.location.search).toContain('q=venda'))
  expect(await main.findByRole('button', { name: 'Todas 1' })).toBeTruthy()
})

test.each([
  ['cópia que deu certo', ran(), 'Deu certo', 'ok'],
  ['cópia que caiu', ran(FELL), 'Caiu em 02/11 às 10:02', 'failed'],
  ['cópia rodando', ran({ outcome: 'RUNNING' }), 'Rodando', null],
  ['cópia parando', ran({ outcome: 'RUNNING', stopping: true }), 'Parando', null],
  ['cópia parada', ran({ outcome: 'INTERRUPTED' }), 'Parada', null],
  ['tabela construída', treated(), 'Deu certo', 'ok'],
  ['tabela que falhou', treated({ result: 'FAILED' }), 'Falhou às 10:05', 'failed'],
  ['tabela retida', treated({ result: 'HELD' }), 'Retida', 'failed'],
  ['tabela que não rodou', treated({ result: 'SKIPPED' }), 'Não rodou', null],
  ['rodada em andamento', treated({ state: 'RUNNING' }), 'Rodando', null],
  ['rodada parada', treated({ state: 'STOPPED' }), 'Parada', null],
  [
    'rodada que falhou antes das tabelas',
    treated({ state: 'FAILED' }),
    'Falhou às 10:05',
    'failed',
  ],
] as const)('estados: %s', async (_, run, pill, counted) => {
  open(dayOfRuns([run]))
  const main = await page()

  const table = within(
    main.getByRole('table', { name: counted === 'failed' ? 'Precisa de você' : 'O resto de hoje' }),
  )
  expect(table.getByText(pill)).toBeTruthy()
  expect(
    main.getByRole('button', { name: `Falharam ${counted === 'failed' ? 1 : 0}` }),
  ).toBeTruthy()
  expect(main.getByRole('button', { name: `Deram certo ${counted === 'ok' ? 1 : 0}` })).toBeTruthy()
})

test('detalhe: estado, gatilho, duração, linhas, memória e CPU no pico', async () => {
  open(
    dayOfRuns([
      ran({
        machine: {
          allocated: { vcpu: 1, memoryMib: 512 },
          peak: { vcpu: 0.1, memoryMib: 41 },
          everySeconds: 5,
          samples: [],
        },
      }),
    ]),
  )
  await page()

  const facts = detail()
  for (const term of ['Estado', 'Gatilho', 'Duração', 'Linhas escritas']) {
    expect(facts.getByText(term)).toBeTruthy()
  }
  expect(facts.getByText('A cada 24 h')).toBeTruthy()
  expect(facts.getByText('2 min 14 s')).toBeTruthy()
  expect(facts.getByText('41 MB')).toBeTruthy()
  expect(facts.getByText('de 512 MB')).toBeTruthy()
  expect(facts.getByText('de 1 vCPU')).toBeTruthy()
})

test('sem medida: uma cópia sem medida diz "Não medida", nunca zero', async () => {
  open(dayOfRuns([ran({ machine: null })]))
  await page()

  expect(detail().getAllByText('Não medida')).toHaveLength(2)
})

test('ligação recusada: a ação é conectar de novo, em vez de pedir outra cópia', async () => {
  let asked = 0
  open(dayOfRuns([ran(FELL)]))
  const refused = connectionOf({
    id: ConnectionId.parse('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
    name: 'Matriz',
    state: 'NEEDS_REAUTH',
  })
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/connections`, () =>
      HttpResponse.json(
        ConnectionList.parse({ connectors: [SANKHYA], connections: [refused], mayManage: true }),
      ),
    ),
    http.post(`*/api/companies/${COMPANY.id}/connections/:connectionId/lake-copy/runs`, () => {
      asked += 1
      return HttpResponse.json({}, { status: 500 })
    }),
  )
  await page()

  const reconnect = await detail().findByRole('button', { name: 'Conectar de novo' })
  expect(detail().queryByRole('button', { name: 'Copiar de novo' })).toBeNull()
  fireEvent.click(reconnect)

  expect(await screen.findByRole('dialog')).toBeTruthy()
  expect(asked).toBe(0)
})

test('quem não gere cópias vê Copiar de novo desligado', async () => {
  open(dayOfRuns([ran(FELL)]), PAGE, 'member')
  await page()

  const again = await detail().findByRole('button', { name: 'Copiar de novo' })
  expect(again.hasAttribute('disabled')).toBe(true)
})

test('nada rodou: a tela diz e leva a Integrações', async () => {
  open(
    listDataRuns.success.body.parse({
      day: '2026-11-02',
      runs: [],
      hours: Array.from({ length: DAY_HOURS }, () => ({ ok: 0, failed: 0 })),
    }),
  )
  const main = await page()

  expect(await main.findByText('Nada rodou ainda')).toBeTruthy()
  expect(main.getByRole('link', { name: 'Ir para Fontes' }).getAttribute('href')).toBe(
    `/${COMPANY.nickname}/data/sources?view=connectors`,
  )
})

test('quem não vê todas as execuções não lê que nada rodou, nem o que rodou', async () => {
  open(dayOfRuns([]), PAGE, 'developer')
  const main = await page()

  expect(await main.findByText('Nada para você ver hoje')).toBeTruthy()
  expect(main.getByText('Aqui aparecem as execuções das tabelas que você pode ler.')).toBeTruthy()
  expect(main.queryByText('Nada rodou ainda')).toBeNull()
  expect(main.queryByRole('link', { name: 'Ir para Fontes' })).toBeNull()
})

test('gatilho: quem pediu, pelo nome; sem pedido, o que a disparou', async () => {
  const asked = { ...ran(), requestedBy: { id: 'ana', name: 'Ana Souza' } }
  open(dayOfRuns([DataRun.parse(asked)]))
  await page()

  expect(detail().getByText('Pedido por Ana Souza')).toBeTruthy()
})

test('registro: a frase de cada código na hora de Brasília, a falha marcada', async () => {
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/data-runs/:kind/:runId/log`, () =>
      HttpResponse.json({
        kind: 'LINES',
        lines: [
          { at: '2026-11-02T13:00:00.000Z', code: 'PUBLISHED', fields: { table: 'venda' } },
          { at: '2026-11-02T13:01:00.000Z', code: 'SOURCE_EMPTIED', fields: { table: 'item' } },
          { at: '2026-11-02T13:02:00.000Z', code: 'PUBLISH_FAILED', fields: { table: 'nota' } },
        ],
      }),
    ),
  )
  open(dayOfRuns([ran(FELL)]))
  await page()

  const first = (await detail().findByText('Tabela publicada (venda)')).closest('li')
  const fell = detail().getByText('A fonte veio vazia (item)').closest('li')
  expect(first?.textContent).toBe('10:00:00Tabela publicada (venda)')
  expect(first?.hasAttribute('data-failed')).toBe(false)
  expect(fell?.hasAttribute('data-failed')).toBe(true)
  const unpublished = detail().getByText('Não foi possível publicar a tabela (nota)').closest('li')
  expect(unpublished?.hasAttribute('data-failed')).toBe(true)
})

const UNAVAILABLE = { kind: 'UNAVAILABLE' }
const LOGGED = {
  kind: 'LINES',
  lines: [{ at: '2026-11-02T13:01:00.000Z', code: 'RESULT_WRITTEN', fields: { outcome: 'ERROR' } }],
}

// A execução que o Hub encerra sem tarefa não tem registro da tarefa: o motivo vem da execução.
test.each([
  {
    of: 'a cópia',
    run: ran({
      ...FELL,
      code: 'COPY_LAKE_WRITE_FAILED',
      failedTable: 'sankhya__unidades',
      system: {
        status: null,
        code: 'TABLE_NOT_FOUND',
        message: "Table 'bronze.sankhya__unidades' does not exist",
        reference: '26e2f087',
      },
    }),
    log: LOGGED,
    line: "10:02:14Parou em sankhya__unidades. Não deu para gravar no lake (TABLE_NOT_FOUND). A próxima execução tenta de novo. O lake respondeu: “Table 'bronze.sankhya__unidades' does not exist”. Referência: 26e2f087",
  },
  {
    of: 'a cópia sem tarefa',
    run: ran({ ...FELL, code: 'COPY_LAKE_UNAVAILABLE' }),
    log: UNAVAILABLE,
    line: /^10:02:14.*A próxima execução tenta de novo\.$/,
  },
  {
    of: 'o tratamento, pela tabela',
    run: treated({ result: 'FAILED' }),
    log: UNAVAILABLE,
    line: '10:05:00gold.venda: A última execução falhou: o motor de tratamento falhou',
  },
  {
    of: 'o tratamento que não chegou a tabela',
    run: treated({ state: 'FAILED' }),
    log: LOGGED,
    line: '10:05:00A última execução não terminou: a execução não conseguiu começar',
  },
])('registro: $of que caiu fecha com o motivo, destacado', async ({ run, log, line }) => {
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/data-runs/:kind/:runId/log`, () =>
      HttpResponse.json(log),
    ),
  )
  open(dayOfRuns([run]))
  await page()

  const region = within(await detail().findByRole('region', { name: 'Registro' }))
  const last = region.getAllByRole('listitem').at(-1)
  expect(last?.textContent).toMatch(line)
  expect(last?.hasAttribute('data-failed')).toBe(true)
})

test('registro indisponível: o resto do detalhe continua', async () => {
  open(dayOfRuns([ran()]))
  await page()

  expect(await detail().findByText('O registro desta execução não está disponível')).toBeTruthy()
  expect(detail().getByText('Gatilho')).toBeTruthy()
})

test('medida do tratamento: o dado lido e o tempo no motor, ou "Não medida"', async () => {
  const measured = { ...treated(), measure: { scannedBytes: 3 * 1024 * 1024, engineMs: 134_000 } }
  open(dayOfRuns([DataRun.parse(measured)]))
  await page()

  expect(detail().getByText('3 MB')).toBeTruthy()
  expect(detail().queryByText('Não medida')).toBeNull()
})

test('o que o tratamento escreveu diz a versão que a rodada construiu, e nada quando não há versão', async () => {
  const built = treated()
  assert.ok(built.kind === 'treatment')
  const [venda] = built.models
  assert.ok(venda)
  const unversioned = DataRun.parse({
    ...built,
    models: [venda, { ...venda, name: 'margem', version: null }],
  })
  open(dayOfRuns([unversioned]))
  await page()

  const wrote = within(detail().getByRole('region', { name: 'O que escreveu' }))
  const [first, second] = wrote.getAllByRole('listitem')
  expect(first?.textContent).toContain('v2')
  expect(second?.textContent).not.toMatch(/v\d/)
})
