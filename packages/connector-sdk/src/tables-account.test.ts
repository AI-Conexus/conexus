// The tables each account has of its own (#1876 criterion 6): found beside the declared ones, with
// their columns asked of the account and their rows read by those columns' names.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Connector, ConnectorTables, TableMode, TableReach } from '@conexus/connector-sdk'
import {
  copiedDeclarationOf,
  defineConnector,
  defineTables,
  discoverTables,
  readTablePage,
  SourceTable,
  sourceOf,
  withAccountTables,
} from '@conexus/connector-sdk'
import type { CadernoFake, CadernoNotebook } from '@conexus/connector-sdk/testing'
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

test('as colunas que a leitura deixa de fora saem com a tabela', async () => {
  const [notebook] = CONTA_DOIS
  assert.ok(notebook)
  const gapped = { ...notebook, folhas: notebook.folhas.map((sheet) => ({ ...sheet, fora: 2 })) }
  const found = await discoverTables(await listed(cadernoFake([gapped])))
  assert.deepEqual(
    found.map(({ declaration, skipped }) => [sourceOf(declaration), skipped]),
    [
      ['NOTAS', undefined],
      ['TITULOS', undefined],
      ['C3_F1', 2],
    ],
  )
})

test('uma tabela copiada é declarada de novo pelo que se guardou dela, sem pedido à fonte', () => {
  const fixed = copiedDeclarationOf(caderno, 'NOTAS', 'outro nome')
  assert.equal(fixed?.label['pt-BR'], 'Notas')
  const own = copiedDeclarationOf(caderno, 'C1_F1', 'Preços: Atual')
  assert.deepEqual([own && sourceOf(own), own?.label['pt-BR']], ['C1_F1', 'Preços: Atual'])
  assert.equal(copiedDeclarationOf(armazem, 'C1_F1', 'Preços: Atual'), undefined)
  assert.equal(copiedDeclarationOf(caderno, 'C1-F1', 'x'), undefined)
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

test('a lista que não termina para depois das páginas que o conector declara, em vez de girar', async () => {
  const fake = cadernoFake()
  fake.lists.endless = true
  let asked = 0
  const reach = await tableReachOf(caderno, fake)
  const counted: TableReach = {
    ...reach,
    send(request, a) {
      if (request.path === '/cadernos') asked += 1
      return reach.send(request, a)
    },
  }
  assert.partialDeepStrictEqual(await withAccountTables(counted), {
    kind: 'FAILED',
    code: 'COPY_SOURCE_UNREADABLE',
    system: { code: 'ACCOUNT_LIST_ENDLESS' },
  })
  assert.equal(asked, caderno.tables?.account?.pages)
})

function sheet(id: string, tabela?: string): CadernoNotebook['folhas'][number] {
  return {
    id,
    nome: id,
    colunas: [{ name: 'linha', type: 'bigint', description: null }],
    linhas: [],
    ...(tabela === undefined ? {} : { tabela }),
  }
}

test('uma tabela da conta que o conector não declara, ou que repete outra, para a lista com o código do kit', async () => {
  const accounts: [string, CadernoNotebook[]][] = [
    ['um id de 41 a 60 letras', [{ id: 'C1', nome: 'Longa', folhas: [sheet('F'.repeat(45))] }]],
    ['um id com __', [{ id: 'C1', nome: 'Dupla', folhas: [sheet('_F')] }]],
    [
      'duas que só diferem em maiúsculas',
      [
        { id: 'C1', nome: 'Um', folhas: [sheet('F1')] },
        { id: 'c1', nome: 'Outro', folhas: [sheet('F1')] },
      ],
    ],
    ['o id de uma fixa', [{ id: 'C1', nome: 'Títulos', folhas: [sheet('F1', 'TITULOS')] }]],
  ]
  for (const [why, account] of accounts)
    assert.partialDeepStrictEqual(
      await withAccountTables(await tableReachOf(caderno, cadernoFake(account))),
      {
        kind: 'FAILED',
        code: 'COPY_SOURCE_UNREADABLE',
        system: { code: 'ACCOUNT_TABLE_UNDECLARED' },
      },
      why,
    )
})

test('uma tabela da conta sem a coluna da chave não se lê, e excluir a chave é recusado', async () => {
  const lacking = cadernoFake([
    {
      id: 'C1',
      nome: 'Sem linha',
      folhas: [{ ...sheet('F1'), colunas: [{ name: 'meta', type: 'text', description: null }] }],
    },
  ])
  const found = await discoverTables(await listed(lacking))
  assert.partialDeepStrictEqual(
    found.find(({ declaration }) => sourceOf(declaration) === 'C1_F1'),
    { columns: null, failed: { code: 'COPY_SOURCE_UNREADABLE' } },
  )
  // Excluding a key column is refused when the connector is defined (`assertTable`).
  assert.throws(() => declaring({ kind: 'FULL' }, { exclude: ['linha'] }), /excludes linha/)
})

test('as leituras da conta têm nome e resumo nos dois idiomas, e a lista lê ao menos uma página', () => {
  const tables = caderno.tables ?? assert.fail()
  const account = tables.account ?? assert.fail()
  assert.throws(
    () =>
      defineConnector({
        ...caderno,
        tables: {
          ...tables,
          account: { ...account, places: { ...account.places, label: { 'pt-BR': '', en: 'x' } } },
        },
      }),
    /cadernos/,
  )
  for (const [read, id] of [
    ['tables', 'folhas'],
    ['columns', 'colunas'],
  ] as const)
    assert.throws(
      () =>
        defineConnector({
          ...caderno,
          tables: {
            ...tables,
            account: { ...account, [read]: { ...account[read], label: { 'pt-BR': '', en: 'x' } } },
          },
        }),
      new RegExp(id),
    )
  for (const pages of [0, undefined])
    assert.throws(
      () =>
        defineConnector({
          ...caderno,
          tables: { ...tables, account: Object.assign({}, account, { pages }) },
        }),
      /A list of the account reads pages/,
    )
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
  source: {
    kind: 'OPERATION',
    operation: 'linhas',
    input: { caderno: 'C1', folha: 'F1' },
    id: 'FIXA',
  },
  key: ['linha'],
  history: false,
  columns: { kind: 'DISCOVERED', exclude: [] },
} as const

function declaring(
  mode: TableMode,
  a: Readonly<{ tables?: ConnectorTables; source?: object; exclude?: string[] }> = {},
): Connector {
  const tables = a.tables ?? caderno.tables ?? assert.fail()
  const table = {
    ...DISCOVERING,
    mode,
    deletes: { kind: 'WHOLE_READ' },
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
    () => declaring({ kind: 'FULL' }, { source: { id: undefined } }),
    /reads an operation, so it declares its columns/,
    'a table of an operation discovers only when it names the table it was found by',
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
