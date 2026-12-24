import type { LakeColumnKind } from '@conexus/hub-api'
import { LakeCopyRun, LakeRun, LakeTablesOfConnection } from '@conexus/hub-api'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { connectionsHub, mount, sourceOf, viewOf } from '../test-hub.tsx'
import { MATRIZ, openTables } from '../test-lake.tsx'
import { columnKindText } from '../utils/lake-run-sentences.ts'
import { copiedLake, RUNNING_ROUND } from '../utils/test-lake-fixtures.ts'

const server = hubServer()
const ASK = 'Ler de novo'
function sentenceIn(where: string) {
  return `A coluna QTDNEG mudou de tipo no Sankhya: era número inteiro, agora é número com 2 casas decimais. Para trazer a tabela com o tipo novo, clique Ler de novo em ${where}. As outras tabelas foram atualizadas.`
}
/** The founder's text names the table by its label where the screen has it. */
const SENTENCE = sentenceIn('Itens das notas')
const SUNDAY = 'A leitura inteira de domingo também resolve.'

const CHANGED = LakeRun.parse({
  id: '00000000-0000-4000-8000-0000000000a4',
  startedAt: '2026-12-09T11:01:00.000Z',
  endedAt: '2026-12-09T11:05:00.000Z',
  whole: false,
  attempt: 1,
  retryAt: null,
  outcome: 'ERROR',
  code: 'COPY_COLUMN_TYPE_CHANGED',
  failedTable: 'sankhya__tgfite',
  hiddenTable: false,
  system: null,
  changedColumn: {
    name: 'QTDNEG',
    from: { type: 'bigint', decimal: null },
    to: { type: 'numeric', decimal: { precision: 12, scale: 2 } },
  },
  read: 10,
  written: 10,
  machine: null,
})

/** Two copied tables of a round that stopped on the second one's column. */
function changed(fields: Partial<LakeTablesOfConnection> = {}, lastRun: LakeRun = CHANGED) {
  const lake = copiedLake(['TGFCAB', 'TGFITE'], { lastRun, ...fields })
  return LakeTablesOfConnection.parse({
    ...lake,
    tables: lake.tables.map((table) =>
      table.copy.kind === 'MARKED' ? { ...table, copy: { ...table.copy, lastRun } } : table,
    ),
  })
}

test('a tabela diz a coluna, o que era e o que é; o botão sai só nela, pergunta antes e pede só aquela tabela', async () => {
  const { section, sent } = await openTables(server, { mayManage: true, lake: changed() })
  expect(within(section).getAllByText(`${SENTENCE} ${SUNDAY}`)).toHaveLength(2)
  const button = within(section).getByRole('button', { name: ASK })
  expect(button.closest('li')?.textContent).toContain('Itens das notas')

  fireEvent.click(button)
  const dialog = await screen.findByRole('alertdialog', { name: 'Ler Itens das notas de novo?' })
  expect(dialog.textContent).toContain(
    'O lake troca o que tem desta tabela. A coluna QTDNEG volta como número com 2 casas decimais.',
  )
  expect(dialog.textContent).toContain('Vem inteira: o que foi apagado no Sankhya sai do lake.')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(sent.filter((one) => one.method !== 'GET')).toHaveLength(0)

  fireEvent.click(within(section).getByRole('button', { name: ASK }))
  const asked = await screen.findByRole('alertdialog')
  fireEvent.click(within(asked).getByRole('button', { name: ASK }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  const writes = sent.filter((one) => one.method !== 'GET')
  expect(writes.map((one) => one.body)).toEqual([{ whole: false, wholeTable: 'TGFITE' }])
})

test('sem a leitura inteira de domingo a frase não fala dela', async () => {
  const lake = changed({ fullRead: 'OFF', nextFull: null })
  const { section } = await openTables(server, { mayManage: true, lake })
  expect(within(section).getAllByText(SENTENCE)).toHaveLength(2)
})

test('quem não gerencia as cópias vê o botão desligado, que não abre o diálogo', async () => {
  const { section, sent } = await openTables(server, { mayManage: false, lake: changed() })
  expect(within(section).getAllByText(`${SENTENCE} ${SUNDAY}`)).toHaveLength(2)
  const button = within(section).getByRole('button', { name: ASK })
  expect(button.hasAttribute('disabled')).toBe(true)
  fireEvent.click(button)
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(sent.filter((one) => one.method !== 'GET')).toHaveLength(0)
})

test('com uma rodada aberta o botão fica desligado', async () => {
  const lake = changed({}, RUNNING_ROUND)
  const running = LakeTablesOfConnection.parse({
    ...lake,
    tables: lake.tables.map((table) =>
      table.copy.kind === 'MARKED' && table.source === 'TGFITE'
        ? { ...table, copy: { ...table.copy, lastRun: CHANGED } }
        : table,
    ),
  })
  const { section } = await openTables(server, { mayManage: true, lake: running })
  const button = within(section).getByRole('button', { name: ASK })
  expect(button.hasAttribute('disabled')).toBe(true)
})

test('outra falha não mostra o botão', async () => {
  const lost = LakeRun.parse({ ...CHANGED, code: 'COPY_SOURCE_REFUSED', changedColumn: null })
  const { section } = await openTables(server, { mayManage: true, lake: changed({}, lost) })
  expect(within(section).queryByRole('button', { name: ASK })).toBeNull()
})

async function openRuns(run: LakeRun, tables: unknown[] = []) {
  const view = viewOf({ connections: [MATRIZ], lake: copiedLake(['TGFITE']) })
  const round = LakeCopyRun.parse({ run, tables })
  server.use(
    ...connectionsHub(view).handlers,
    http.get('*/api/companies/:companyId/connections/:connectionId/lake-copy/runs', () =>
      HttpResponse.json([round]),
    ),
  )
  mount(sourceOf(MATRIZ))
  fireEvent.click(await screen.findByRole('tab', { name: 'Últimas cópias' }))
  const list = await screen.findByRole('table', { name: 'Rodadas da cópia' })
  fireEvent.click(within(list).getByRole('button', { name: '09/12 08:01' }))
  return list
}

test('a aba Rodadas diz onde parou e a coluna', async () => {
  const list = await openRuns(CHANGED)
  expect(list.textContent).toContain(
    `Parou em sankhya__tgfite. ${sentenceIn('sankhya__tgfite')} ${SUNDAY}`,
  )
})

test('a aba Rodadas diz a frase sob a tabela onde parou, pelo nome que a pessoa deu a ela', async () => {
  const itens = {
    id: '00000000-0000-4000-8000-000000000101',
    name: 'sankhya__tgfite',
    label: { 'pt-BR': 'Itens das notas', en: 'Invoice items' },
    state: 'FAILED',
    read: 0,
    startedAt: '2026-12-09T11:02:00.000Z',
    endedAt: null,
    totals: null,
  }
  const list = await openRuns(CHANGED, [itens])
  expect(within(list).getByText(`${SENTENCE} ${SUNDAY}`)).toBeTruthy()
  expect(list.textContent).not.toContain('sankhya__tgfite')
})

test('a aba Rodadas, a quem não lê a tabela: outra tabela, sem a coluna', async () => {
  const hidden = { ...CHANGED, failedTable: null, hiddenTable: true, changedColumn: null }
  const list = await openRuns(LakeRun.parse(hidden))
  expect(list.textContent).toContain(
    'Parou em outra tabela. Uma coluna mudou de tipo no Sankhya. As outras tabelas foram atualizadas.',
  )
  expect(list.textContent).not.toContain('QTDNEG')
})

test('cada tipo em palavras', () => {
  const kinds: [LakeColumnKind, string][] = [
    [{ type: 'bigint', decimal: null }, 'número inteiro'],
    [{ type: 'numeric', decimal: { precision: 12, scale: 2 } }, 'número com 2 casas decimais'],
    [{ type: 'numeric', decimal: { precision: 12, scale: 1 } }, 'número com 1 casa decimal'],
    [{ type: 'numeric', decimal: { precision: 12, scale: 0 } }, 'número sem casas decimais'],
    [{ type: 'numeric', decimal: null }, 'número decimal'],
    [{ type: 'text', decimal: null }, 'texto'],
    [{ type: 'date', decimal: null }, 'data'],
    [{ type: 'timestamp', decimal: null }, 'data e hora'],
    [{ type: 'boolean', decimal: null }, 'sim ou não'],
    [{ type: 'binary', decimal: null }, 'arquivo'],
  ]
  expect(kinds.map(([kind]) => columnKindText(kind))).toEqual(kinds.map(([, text]) => text))
})
