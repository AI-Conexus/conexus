import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ConnectorId } from './definition.ts'
import { defineTables, TableFilter, TableName } from './tables.ts'
import { listedOf } from './tables-deletes.ts'
import { lakeNameOf, suggestedLakeName } from './tables-names.ts'
import { LakeTableName } from './tables-treated.ts'

test('o nome no lago é o prefixo mais o nome, e o da tabela só minúsculo', () => {
  assert.equal(lakeNameOf('armazem__', 'notas'), 'armazem__notas')
  assert.throws(() => lakeNameOf('armazem__', 'x'.repeat(52)), 'até 60')
  assert.throws(() => lakeNameOf('armazem__', 'Notas'), 'um nome com maiúscula não vira nome')
  assert.throws(() => TableName.parse('Notas'), 'só minúsculas')
  assert.throws(() => TableName.parse('x'.repeat(41)), 'até 40')
})

test('o __ separa as pastas: um nome leva até duas, e o nome de uma tabela do kit não leva nenhuma', () => {
  for (const name of ['notas', 'sankhya__notas', 'sankhya__vendas__notas_de_saida'])
    assert.equal(LakeTableName.safeParse(name).success, true, name)
  const refused = [
    'sankhya__vendas__saida__notas',
    'sankhya___notas',
    'sankhya__notas_',
    'sankhya__notas__',
    '__notas',
    'sankhya__2024',
  ]
  for (const name of refused) assert.equal(LakeTableName.safeParse(name).success, false, name)
  for (const name of ['notas__de_saida', 'notas_'])
    assert.equal(TableName.safeParse(name).success, false, name)
})

test('o corte do nome da ligação que cai num _ não deixa dois', () => {
  assert.equal(
    suggestedLakeName({
      connector: ConnectorId.parse('feira-da-vila'),
      table: TableName.parse('periodos_de_faturamento'),
      connectionName: 'Loja oficial da empre sa',
      taken: (name) => name === 'feira_da_vila__periodos_de_faturamento',
    }),
    'feira_da_vila__loja_oficial_da_empre_periodos_de_faturamento',
    'o corte que cai num _ não deixa dois',
  )
})

test('o nome sugerido: o prefixo do conector, o da ligação quando o nome já existe, e nunca acima de 60', () => {
  const armazemId = ConnectorId.parse('armazem')
  const notas = TableName.parse('notas')
  function free() {
    return false
  }
  assert.equal(
    suggestedLakeName({
      connector: armazemId,
      table: notas,
      connectionName: 'Matriz',
      taken: free,
    }),
    'armazem__notas',
  )
  function taken(name: string) {
    return name === 'armazem__notas'
  }
  assert.equal(
    suggestedLakeName({
      connector: armazemId,
      table: notas,
      connectionName: 'Filial São João',
      taken,
    }),
    'armazem__filial_sao_joao_notas',
  )
  const long = suggestedLakeName({
    connector: ConnectorId.parse('feira-da-vila'),
    table: TableName.parse('periodos_de_faturamento'),
    connectionName: 'Loja oficial da empresa no marketplace',
    taken: (name) => name === 'feira_da_vila__periodos_de_faturamento',
  })
  assert.equal(long, 'feira_da_vila__loja_oficial_da_empre_periodos_de_faturamento')
  assert.equal(long.length, 60)
  const names = new Set(['armazem__notas', 'armazem__matriz_notas', 'armazem__matriz_notas_2'])
  function held(name: string) {
    return names.has(name)
  }
  assert.equal(
    suggestedLakeName({
      connector: armazemId,
      table: notas,
      connectionName: 'Matriz',
      taken: held,
    }),
    'armazem__matriz_notas_3',
    'o nome com a ligação também tomado ganha um número',
  )
  assert.equal(
    suggestedLakeName({ connector: armazemId, table: notas, connectionName: '東京', taken: held }),
    'armazem__notas_2',
    'uma ligação sem letra latina não devolve o nome tomado',
  )
  const numbered = suggestedLakeName({
    connector: ConnectorId.parse('feira-da-vila'),
    table: TableName.parse('periodos_de_faturamento'),
    connectionName: 'Loja oficial da empresa no marketplace',
    taken: (name) => !name.endsWith('_2'),
  })
  assert.equal(numbered, 'feira_da_vila__loja_oficial_da_empre_periodos_de_faturamen_2')
  assert.equal(numbered.length, 60, 'o número cabe nos 60')
})

test('a tabela da conta toma o lugar dela como pasta, e o número quando o nome já existe', () => {
  function named(path: readonly [string, string], taken: readonly string[] = []) {
    return suggestedLakeName({
      connector: ConnectorId.parse('caderno'),
      table: TableName.parse('t_1'),
      connectionName: 'Matriz',
      taken: (name) => taken.includes(name),
      path,
    })
  }
  assert.equal(named(['Tabela de preços', 'Atual']), 'caderno__tabela_de_precos__atual')
  assert.equal(named(['2026', '東京']), 'caderno__c_2026__tabela')
  assert.equal(
    named(['Preços', 'Atual'], ['caderno__precos__atual', 'caderno__precos__atual_2']),
    'caderno__precos__atual_3',
  )
  const long = named(['Planilha com um nome muito comprido', 'Aba também comprida demais aqui'])
  assert.equal(long, 'caderno__planilha_com_um_nome_m__aba_tambem_comprida_demais')
  assert.equal(long.length <= 60, true)
})

const COLUMNS = { kind: 'DISCOVERED', exclude: [] } as const
const BASE = {
  label: { 'pt-BR': 'x', en: 'x' },
  description: { 'pt-BR': 'x', en: 'x' },
  group: 'x',
  source: { kind: 'TABLE', table: 'T' },
  history: false,
  columns: COLUMNS,
} as const

function follows(column: string) {
  return { kind: 'CHANGED', column, registry: false } as const
}

const WHOLE = { kind: 'WHOLE_READ' } as const

test('sem deletes: defineTables recusa a tabela que não diz como as linhas apagadas saem', () => {
  const notas = { ...BASE, name: 'notas', key: ['NUNOTA'], mode: follows('DTALTER') }
  assert.deepEqual(
    defineTables({ declared: [{ ...notas, deletes: WHOLE }] }).declared[0]?.deletes,
    WHOLE,
  )
  const untyped: unknown[] = [
    notas,
    { ...notas, deletes: { kind: 'SOFT' } },
    { ...notas, deletes: { kind: 'LISTED' } },
  ]
  // A connector read from JSON reaches defineTables with no type to stop it.
  for (const table of untyped)
    assert.throws(
      () => defineTables({ declared: JSON.parse(JSON.stringify([table])) }),
      /notas declares no way its deleted rows leave/,
    )
})

test('a lista do que saiu: defineTables recusa a que aponta tabela ou chave erradas, vem antes da tabela dela, ou serve a duas', () => {
  const deletes = { kind: 'LISTED', list: 'excluidas', key: ['NUNOTA'] } as const
  const notas = { ...BASE, name: 'notas', key: ['NUNOTA'], mode: follows('DTALTER'), deletes }
  const list = {
    ...BASE,
    name: 'excluidas',
    key: ['NUNOTA', 'DHEXCLUSAO'],
    mode: follows('DHEXCLUSAO'),
    deletes: WHOLE,
  }
  const declared = defineTables({ declared: [notas, list] }).declared
  assert.deepEqual(declared[0]?.deletes, deletes)
  assert.equal(listedOf(declared, TableName.parse('excluidas'))?.table, declared[0])
  assert.deepEqual(listedOf(declared, TableName.parse('excluidas'))?.key, ['NUNOTA'])
  assert.equal(listedOf(declared, TableName.parse('notas')), undefined)
  const itens = { ...notas, name: 'itens' }
  const refused = [
    [[notas], /excluidas removes from notas, not declared/],
    [[list, notas], /excluidas is declared before notas, which it removes from/],
    [
      [{ ...notas, deletes: { ...deletes, key: ['NUNOTA', 'SEQUENCIA'] } }, list],
      /excluidas names 2 of the key of notas/,
    ],
    [
      [
        { ...notas, source: { kind: 'OPERATION', operation: 'lerNotas', input: {} } as const },
        list,
      ],
      /excluidas removes from notas, which is no source table/,
    ],
    [[notas, itens, list], /excluidas is the removal list of notas and itens/],
  ] as const
  for (const [declared, said] of refused) assert.throws(() => defineTables({ declared }), said)
})

test('o filtro por chave recusa uma chave sem uma célula por coluna', () => {
  function accepted(...values: string[][]) {
    return TableFilter.safeParse({ kind: 'KEYS', columns: ['NUNOTA', 'SEQUENCIA'], values }).success
  }
  assert.equal(accepted(['1', '1'], ['2', '1']), true)
  assert.equal(accepted(['1', '1'], ['2']), false)
  assert.equal(accepted(['1', '1', '1']), false)
})
