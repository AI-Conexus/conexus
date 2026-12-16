import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TableDeclaration } from '@conexus/connector-sdk'
import { defineConnector, listedOf, SourceTable } from '@conexus/connector-sdk'
import { assertDeletesColumns, tableReachOf, walkTable } from '@conexus/connector-sdk/testing'
import { discoverTables } from '../index.ts'
import { sankhyaFake } from '../testing.ts'
import { sankhya } from './definition.ts'
import { columnsOf, tableOf } from './test-copy-tables.ts'

function from(table: string, key: string[]) {
  return { table, key }
}

const LISTS = [
  {
    name: 'notas_canceladas',
    label: 'Notas canceladas',
    group: 'vendas',
    source: 'TGFCAN',
    key: ['NUMNOTA', 'CODEMP', 'SERIENOTA', 'DTNEG', 'CODMAQ'],
    mode: 'FULL',
    columns: ['NUMNOTA', 'CODEMP', 'SERIENOTA', 'DTNEG', 'NUNOTA', 'DTCANC', 'MOTCANCEL', 'CODMAQ'],
    from: undefined,
  },
  {
    name: 'notas_excluidas',
    label: 'Notas excluídas',
    group: 'vendas',
    source: 'TGFCAB_EXC',
    key: ['NUNOTA', 'DHEXCLUSAO'],
    mode: 'DHEXCLUSAO',
    columns: ['NUNOTA', 'TIPMOV', 'DHEXCLUSAO', 'DTALTER'],
    from: from('notas', ['NUNOTA']),
  },
  {
    name: 'notas_itens_excluidos',
    label: 'Itens excluídos',
    group: 'vendas',
    source: 'TGFITE_EXC',
    key: ['NUNOTA', 'SEQUENCIA', 'DHEXCLUSAO'],
    mode: 'DHEXCLUSAO',
    columns: ['NUNOTA', 'SEQUENCIA', 'DHEXCLUSAO'],
    from: from('notas_itens', ['NUNOTA', 'SEQUENCIA']),
  },
  {
    name: 'financeiro_excluido',
    label: 'Títulos excluídos',
    group: 'financeiro',
    source: 'TGFFIN_EXC',
    key: ['NUFIN', 'DHEXCLUSAO'],
    mode: 'DHEXCLUSAO',
    columns: ['NUFIN', 'DHEXCLUSAO'],
    from: from('financeiro', ['NUFIN']),
  },
]

test('as listas do que saiu: a chave termina na data da exclusão, quem excluiu fica de fora e cada lista diz de que tabela tira', async () => {
  const found = await discoverTables(await tableReachOf(sankhya, sankhyaFake()))
  function fromOf(list: TableDeclaration['name']) {
    const listed = listedOf(sankhya.tables?.declared ?? [], list)
    return listed === undefined ? undefined : from(listed.table.name, [...listed.key])
  }
  const lists = [
    'notas_canceladas',
    'notas_excluidas',
    'notas_itens_excluidos',
    'financeiro_excluido',
  ]
  const seen = found
    .filter(({ declaration }) => lists.includes(declaration.name))
    .map(({ declaration: { name, label, group, source, key, mode }, columns }) => ({
      name,
      label: label['pt-BR'],
      group,
      source: source.kind === 'TABLE' ? source.table : '',
      key,
      mode: mode.kind === 'CHANGED' ? mode.column : mode.kind,
      columns: columns?.map((column) => column.name),
      from: fromOf(name),
    }))
  assert.deepEqual(seen, LISTS)
})

test('a lista de exclusão se pagina pela chave que termina numa data, e a mesma chave excluída duas vezes vem as duas', async () => {
  const reach = await tableReachOf(sankhya, sankhyaFake())
  const tables = sankhya.tables ?? assert.fail()
  const readTable = tables.readTable ?? assert.fail()
  const connector = defineConnector({
    ...sankhya,
    tables: { ...tables, readTable: { ...readTable, page: { rows: 1, bytes: 1_048_576 } } },
  })
  const columns = await columnsOf('notas_itens_excluidos')
  const rows = await walkTable(
    { ...reach, connector },
    tableOf('notas_itens_excluidos'),
    { kind: 'ALL' },
    columns,
  )
  assert.deepEqual(
    rows.map((row) => `${row.NUNOTA}/${row.SEQUENCIA} ${row.DHEXCLUSAO}`),
    [
      '900001/1 2026-10-02T09:00:00',
      '900001/1 2026-10-03T11:30:00',
      '900001/2 2026-10-03T11:30:00',
    ],
  )
})

test('a conformidade recusa a lista cuja coluna não é a da chave da tabela dela, e o dicionário que não responde', async () => {
  const tables = sankhya.tables ?? assert.fail()
  function withTable(name: string, change: Partial<TableDeclaration>) {
    const declared = tables.declared.map((table) =>
      table.name === name ? { ...table, ...change } : table,
    )
    return defineConnector({ ...sankhya, tables: { ...tables, declared } })
  }
  function listing(column: string) {
    const list = tableOf('financeiro_excluido').name
    return withTable('financeiro', { deletes: { kind: 'LISTED', list, key: [column] } })
  }
  const refused = [
    [listing('SEM_COLUNA'), /financeiro_excluido lists no column SEM_COLUNA/],
    [listing('DHEXCLUSAO'), /another type than financeiro has in NUFIN/],
    [withTable('financeiro', { key: ['SEM_COLUNA'] }), /financeiro lists no column SEM_COLUNA/],
    [
      withTable('financeiro', {
        source: { kind: 'TABLE', table: SourceTable.parse('SEM_TABELA') },
      }),
      /financeiro lists no column NUFIN/,
    ],
  ] as const
  for (const [connector, said] of refused)
    await assert.rejects(assertDeletesColumns(connector, sankhyaFake()), said)
})
