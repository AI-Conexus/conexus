// The tables each account has of its own (#1876 criterion 6): found beside the declared ones, with
// their columns asked of the account and their rows read by those columns' names.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ConnectorTables, TableMode, TableReach } from '@conexus/connector-sdk'
import {
  defineConnector,
  defineTables,
  discoverTables,
  readTablePage,
  SourceTable,
  sourceOf,
  withAccountTables,
} from '@conexus/connector-sdk'
import type { CadernoFake } from '@conexus/connector-sdk/testing'
import {
  CONTA_DOIS,
  CONTA_UM,
  caderno,
  cadernoFake,
  runConformance,
  tableReachOf,
} from '@conexus/connector-sdk/testing'
import { ZodError } from 'zod'
import { armazem } from './test-connector.ts'
import { armazemFake } from './test-connector-fake.ts'
import { portugueseOf } from './text.ts'

async function listed(fake: CadernoFake): Promise<TableReach> {
  const reach = await withAccountTables(await tableReachOf(caderno, fake))
  return 'connector' in reach ? reach : assert.fail(reach.code)
}

function shown(reach: TableReach) {
  return (reach.connector.tables?.declared ?? []).map((table) => ({
    source: sourceOf(table),
    label: portugueseOf(table.label),
  }))
}

test('cada conta mostra as próprias tabelas, depois das fixas, com o nome que a pessoa deu', async () => {
  const fixed = [
    { source: 'NOTAS', label: 'Notas' },
    { source: 'TITULOS', label: 'Financeiro' },
  ]
  assert.deepEqual(shown(await listed(cadernoFake(CONTA_UM))), [
    ...fixed,
    { source: 'C1_F1', label: 'Preços: Atual' },
    { source: 'C1_F2', label: 'Preços: Antiga' },
    { source: 'C2_F1', label: 'Metas: 2026' },
  ])
  assert.deepEqual(shown(await listed(cadernoFake(CONTA_DOIS))), [
    ...fixed,
    { source: 'C3_F1', label: 'Estoque: Loja' },
  ])
})

test('a descoberta pede à conta as colunas de cada tabela dela, e a página as lê pelo nome', async () => {
  const reach = await listed(cadernoFake(CONTA_UM))
  const found = await discoverTables(reach)
  function of(source: string) {
    return found.find(({ declaration }) => sourceOf(declaration) === source) ?? assert.fail(source)
  }
  assert.deepEqual(
    of('C2_F1').columns?.map(({ name }) => name),
    ['linha', 'meta'],
  )
  assert.equal(of('NOTAS').columns?.length, 3, 'a declared table discovers as before')
  const atual = of('C1_F1')
  const page = await readTablePage({
    ...reach,
    table: atual.declaration,
    columns: atual.columns ?? assert.fail(),
    filter: { kind: 'ALL' },
    after: null,
  })
  assert.deepEqual(page, {
    kind: 'PAGE',
    rows: [
      { linha: '2', produto: 'Pão', preco: '1.5' },
      { linha: '3', produto: 'Leite', preco: '4.25' },
    ],
    next: null,
  })
})

test('sem tabelas da conta, o alcance volta o mesmo, sem pedido nenhum', async () => {
  const fake = armazemFake()
  const reach = await tableReachOf(armazem, fake)
  let sent = 0
  const counted: TableReach = {
    ...reach,
    send(...a) {
      sent += 1
      return reach.send(...a)
    },
  }
  assert.equal(await withAccountTables(counted), counted)
  assert.equal(sent, 0)
})

test('uma falha ao listar para a lista inteira com o código do kit, sem lista pela metade', async () => {
  const refused = cadernoFake()
  const reach = await tableReachOf(caderno, refused)
  refused.switches.refuseReads = true
  assert.partialDeepStrictEqual(await withAccountTables(reach), {
    kind: 'FAILED',
    code: 'COPY_SOURCE_REFUSED',
  })
  const ended = cadernoFake()
  const later = await tableReachOf(caderno, ended)
  ended.switches.endEveryToken = true
  assert.partialDeepStrictEqual(await withAccountTables(later), {
    kind: 'FAILED',
    code: 'COPY_SOURCE_NEEDS_REAUTH',
  })
})

test('a lista que pede sempre a mesma página seguinte para, em vez de girar', async () => {
  const fake = cadernoFake()
  fake.lists.repeatNext = true
  assert.partialDeepStrictEqual(await withAccountTables(await tableReachOf(caderno, fake)), {
    kind: 'FAILED',
    code: 'COPY_SOURCE_UNREADABLE',
  })
})

test('a tabela da conta se nomeia pelo id em que foi achada', () => {
  const table =
    caderno.tables?.account?.declare({
      id: SourceTable.parse('C9_F9'),
      name: 'Nova',
      input: { caderno: 'C9', folha: 'F9' },
    }) ?? assert.fail()
  assert.deepEqual(table.source, {
    kind: 'OPERATION',
    operation: 'linhas',
    input: { caderno: 'C9', folha: 'F9' },
    id: 'C9_F9',
  })
  assert.equal(sourceOf(table), 'C9_F9')
})

const DISCOVERING = {
  name: 'folha_fixa',
  label: { 'pt-BR': 'Folha fixa', en: 'Fixed sheet' },
  description: { 'pt-BR': 'Uma folha.', en: 'A sheet.' },
  group: 'cadastros',
  source: { kind: 'OPERATION', operation: 'linhas', input: { caderno: 'C1', folha: 'F1' } },
  key: ['linha'],
  history: false,
  columns: { kind: 'DISCOVERED', exclude: [] },
} as const

function declaring(
  mode: TableMode,
  a: Readonly<{ tables?: ConnectorTables; source?: object; exclude?: string[] }> = {},
) {
  const tables = a.tables ?? caderno.tables ?? assert.fail()
  const table = {
    ...DISCOVERING,
    mode,
    source: { ...DISCOVERING.source, ...a.source },
    columns: { kind: 'DISCOVERED', exclude: a.exclude ?? [] },
  } as const
  return defineConnector({
    ...caderno,
    tables: {
      ...tables,
      declared: [...tables.declared, ...defineTables({ declared: [table] }).declared],
    },
  })
}

test('uma tabela de operação descobre as colunas só num conector com tabelas da conta', () => {
  assert.equal(declaring({ kind: 'FULL' }).tables?.declared.at(-1)?.name, 'folha_fixa')
  const { account: _account, ...without } = caderno.tables ?? assert.fail()
  assert.throws(
    () => declaring({ kind: 'FULL' }, { tables: without }),
    /reads an operation, so it declares its columns/,
  )
  assert.throws(
    () => declaring({ kind: 'CHANGED', column: 'linha', registry: true }),
    /follows linha, which linhas cannot filter/,
  )
  const pedidos = { operation: 'pedidos', input: {} }
  function changed(column: string) {
    return declaring({ kind: 'CHANGED', column, registry: true }, { source: pedidos })
  }
  assert.equal(changed('alterado').tables?.declared.at(-1)?.name, 'folha_fixa')
  assert.throws(() => changed('id'), /follows id, which pedidos cannot filter/)
  assert.throws(() => declaring({ kind: 'FULL' }, { source: { id: '9_FOLHA' } }), ZodError)
})

test('a coluna excluída de uma tabela da conta não é lida', async () => {
  const connector = declaring({ kind: 'FULL' }, { exclude: ['preco'] })
  const found = await discoverTables(await tableReachOf(connector, cadernoFake()))
  const fixa = found.find(({ declaration }) => declaration.name === 'folha_fixa')
  assert.deepEqual(
    fixa?.columns?.map(({ name }) => name),
    ['linha', 'produto'],
  )
})

runConformance(caderno, cadernoFake())
