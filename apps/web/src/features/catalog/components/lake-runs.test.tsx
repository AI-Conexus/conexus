import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../lib/test-hub.tsx'
import { LIST, lakeRun, lakeTable, openData } from '../test-hub.tsx'

// What a round that did not complete says on the page of a lake table: the sentence of its code, the system's answer and the kind of read.
const server = hubServer()

const TABLE = lakeTable()

type Held = Parameters<typeof openData>[1]

async function page(held: Held) {
  openData(server, { tables: [TABLE], ...held }, `${LIST}/bronze/${TABLE.name}`)
  await screen.findByRole('tab', { name: 'Linhas' })
  return within(screen.getByRole('main'))
}

async function tab(held: Held, name: string) {
  const main = await page(held)
  fireEvent.click(main.getByRole('tab', { name: new RegExp(name) }))
  return main
}

test('Execuções: a rodada com erro diz a frase do código, onde parou e a resposta do sistema por extenso', async () => {
  const failed = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_UNREACHABLE',
    failedTable: 'sankhya__notas',
    system: { status: 504, code: 'GATEWAY', message: 'O gateway respondeu 504 depois de 60 s.' },
  })
  const main = await tab({ runs: { [TABLE.id]: [failed] } }, 'Execuções')
  const alert = await main.findByRole('alert')
  expect(alert.textContent).toBe(
    'Parou em Notas e pedidos. Sankhya não respondeu. A próxima execução tenta de novo.' +
      'Sankhya respondeu 504, código GATEWAY: O gateway respondeu 504 depois de 60 s.',
  )
})

test('Execuções: a rodada com erro de código do Hub ou da AWS diz só a frase da matriz, nunca o texto do system', async () => {
  const lost = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_TASK_LOST',
    failedTable: null,
    system: { status: null, code: null, message: 'Essential container in task exited' },
  })
  const main = await tab({ runs: { [TABLE.id]: [lost] } }, 'Execuções')
  const alert = await main.findByRole('alert')
  expect(alert.textContent).toBe(
    'A cópia parou antes de terminar. A próxima execução tenta de novo.',
  )
  expect(main.queryByText(/Essential container/)).toBeNull()
  expect(main.queryByText(/respondeu/)).toBeNull()
})

test('Execuções: o código da AWS que não grava no lago também não mostra o system', async () => {
  const failed = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_LAKE_WRITE_FAILED',
    failedTable: null,
    system: { status: null, code: null, message: 'AccessDenied' },
  })
  const main = await tab({ runs: { [TABLE.id]: [failed] } }, 'Execuções')
  expect((await main.findByRole('alert')).textContent).toBe(
    'Não deu para gravar no lake. A próxima execução tenta de novo.',
  )
})

test('Execuções: a falha do lake que só fala de nomes diz o nome do erro e a frase do motor', async () => {
  const failed = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_LAKE_WRITE_FAILED',
    failedTable: null,
    system: {
      status: null,
      code: 'TABLE_NOT_FOUND',
      message: "Table 'bronze.sankhya__notas' does not exist",
    },
  })
  const main = await tab({ runs: { [TABLE.id]: [failed] } }, 'Execuções')
  expect((await main.findByRole('alert')).textContent).toBe(
    'Não deu para gravar no lake (TABLE_NOT_FOUND). A próxima execução tenta de novo.' +
      "O lake respondeu: “Table 'bronze.sankhya__notas' does not exist”.",
  )
})

test('Execuções: a falha da publicação diz a tabela e que o lago está em dia, sem o system', async () => {
  const failed = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_PUBLISH_FAILED',
    failedTable: 'sankhya__notas',
    system: { status: null, code: '57014', message: null },
  })
  const main = await tab({ runs: { [TABLE.id]: [failed] } }, 'Execuções')
  expect((await main.findByRole('alert')).textContent).toBe(
    'Parou em Notas e pedidos. Não deu para entregar uma tabela a um app. O lake está em dia; a próxima execução tenta de novo.',
  )
})

test('Execuções: um sistema que não é HTTP e respondeu só com a mensagem diz o nome do sistema', async () => {
  const failed = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_REFUSED',
    failedTable: null,
    system: { status: null, code: null, message: 'Conexão recusada' },
  })
  const main = await tab({ runs: { [TABLE.id]: [failed] } }, 'Execuções')
  expect((await main.findByRole('alert')).textContent).toBe(
    'Sankhya recusou a leitura.Sankhya respondeu: Conexão recusada',
  )
})

const ELSEWHERE = lakeRun({
  outcome: 'ERROR',
  code: 'COPY_SOURCE_REFUSED',
  failedTable: null,
  hiddenTable: true,
  changedColumn: null,
  system: null,
})

test('Execuções: a rodada que parou numa tabela que a pessoa não lê diz só que foi em outra', async () => {
  const main = await tab({ runs: { [TABLE.id]: [ELSEWHERE] } }, 'Execuções')
  expect((await main.findByRole('alert')).textContent).toBe(
    'Parou em outra tabela. Sankhya recusou a leitura.',
  )
})

test('faixa: a última rodada que parou numa tabela que a pessoa não lê diz o mesmo', async () => {
  const main = await page({ tables: [lakeTable({ lastRun: ELSEWHERE })] })
  expect(main.getByRole('alert').textContent).toContain(
    'Parou em outra tabela. Sankhya recusou a leitura.',
  )
})

test('Execuções: a rodada interrompida diz Interrompida. e só o tipo da leitura, sem Completa', async () => {
  const main = await tab(
    { runs: { [TABLE.id]: [lakeRun({ outcome: 'INTERRUPTED', whole: false })] } },
    'Execuções',
  )
  expect(await main.findByText('Interrompida.')).toBeTruthy()
  expect(main.getByText('Só o que mudou')).toBeTruthy()
  expect(main.queryByText(/Completa/)).toBeNull()
})

test('Execuções: a rodada com erro diz Inteira, sem Completa', async () => {
  const failed = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_TASK_LOST',
    failedTable: null,
    system: null,
    whole: true,
  })
  const main = await tab({ runs: { [TABLE.id]: [failed] } }, 'Execuções')
  const table = await main.findByRole('table', { name: 'Execuções da tabela' })
  expect(within(table).getByText('Inteira')).toBeTruthy()
  expect(within(table).queryByText(/Completa/)).toBeNull()
})

test('Execuções: a rodada aberta mostra onde a tabela está, as linhas lidas e há quanto tempo corre', async () => {
  const open = lakeRun({
    outcome: 'RUNNING',
    startedAt: new Date(Date.now() - 370_000).toISOString(),
    progress: { state: 'COPYING', read: 30000 },
  })
  const main = await tab({ runs: { [TABLE.id]: [open] } }, 'Execuções')
  const table = await main.findByRole('table', { name: 'Execuções da tabela' })
  expect(within(table).getByText('Copiando · 30.000 linhas')).toBeTruthy()
  expect(within(table).getByText('30.000')).toBeTruthy()
  expect(within(table).getByText(/^6 min 1\d s$/)).toBeTruthy()
})

/** The time on the screen's clock, so the assertion holds in any time zone. */
function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

const RETRY_AT = '2026-11-02T13:04:00.000Z'

test('Execuções: a rodada com nova tentativa marcada diz a hora dela, e a terceira que falha diz que foram três', async () => {
  const outages = [
    ['COPY_SOURCE_UNREACHABLE', 'Sankhya não respondeu'],
    ['COPY_LAKE_UNAVAILABLE', 'A AWS não iniciou a cópia'],
    ['COPY_TASK_LOST', 'A cópia parou antes de terminar'],
    ['COPY_LAKE_WRITE_FAILED', 'Não deu para gravar no lake'],
  ] as const
  const runs = outages.flatMap(([code], at) => [
    lakeRun({
      id: `55555555-5555-4555-8555-55555555556${at}`,
      outcome: 'ERROR',
      code,
      failedTable: null,
      system: null,
      attempt: 2,
      retryAt: RETRY_AT,
    }),
    lakeRun({
      id: `55555555-5555-4555-8555-55555555557${at}`,
      outcome: 'ERROR',
      code,
      failedTable: null,
      system: null,
      attempt: 3,
    }),
  ])
  const main = await tab({ runs: { [TABLE.id]: runs } }, 'Execuções')

  const said = (await main.findAllByRole('alert')).map((alert) => alert.textContent)

  expect(said).toEqual(
    outages.flatMap(([, happened]) => [
      `${happened}. O Conexus tenta de novo às ${clock(RETRY_AT)}.`,
      `${happened} em 3 tentativas. A próxima execução tenta de novo.`,
    ]),
  )
  expect(main.getAllByText('Só o que mudou · tentativa 2 de 3')).toHaveLength(4)
  expect(main.getAllByText('Só o que mudou · tentativa 3 de 3')).toHaveLength(4)
})

test('Execuções: a tentativa que completa diz qual foi', async () => {
  const done = lakeRun({ attempt: 3 })
  const main = await tab({ runs: { [TABLE.id]: [done] } }, 'Execuções')
  expect(await main.findByText('Completa · só o que mudou · tentativa 3 de 3')).toBeTruthy()
})

test('Execuções: a próxima rodada é a nova tentativa marcada, quando vem antes do horário normal', async () => {
  const failed = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_UNREACHABLE',
    failedTable: null,
    system: null,
    retryAt: RETRY_AT,
  })
  const main = await tab(
    { tables: [lakeTable({ lastRun: failed })], runs: { [TABLE.id]: [failed] } },
    'Execuções',
  )
  expect(await main.findByText(/nova tentativa/)).toBeTruthy()
})
