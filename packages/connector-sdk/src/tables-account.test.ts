// The tables each account has of its own (#1876 criterion 6): found beside the declared ones, with
// their columns asked of the account and their rows read by those columns' names.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Connector, ConnectorTables, TableMode, TableReach } from '@conexus/connector-sdk'
import {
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
          tables: { ...tables, account: { ...account, pages: pages as number } },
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

type Refusing = Readonly<{ path: string; status: number }>

/** The account's double, refusing one path alone. */
function refusing({ path, status }: Refusing, fake = cadernoFake()): CadernoFake {
  return {
    ...fake,
    handle: async (request) =>
      new URL(request.url).pathname === path
        ? Response.json({ code: 'X', message: 'Recusado.', details: 'Um só.' }, { status })
        : fake.handle(request),
  }
}

const FIRST_PLACE = '/cadernos/C1/folhas'
const FIXED = ['NOTAS', 'TITULOS']

function sources(reach: TableReach) {
  return shown(reach).map(({ source }) => source)
}

test('um lugar que a fonte recusa sozinho perde só as próprias tabelas', async () => {
  for (const status of [403, 404]) {
    const fake = refusing({ path: FIRST_PLACE, status })
    const reach = await withAccountTables(await tableReachOf(caderno, fake))
    if (!('connector' in reach)) return assert.fail(`${status}: ${reach.code}`)
    assert.deepEqual(sources(reach), [...FIXED, 'C2_F1'], String(status))
    assert.deepEqual(
      reach.found?.map(({ id }) => id),
      ['C2_F1'],
    )
  }
})

test('o login recusado, o limite e a fonte fora do ar em um lugar param a lista inteira', async () => {
  const stops = [
    [401, 'COPY_SOURCE_NEEDS_REAUTH'],
    [429, 'COPY_SOURCE_UNREACHABLE'],
    [503, 'COPY_SOURCE_UNREACHABLE'],
    [400, 'COPY_SOURCE_REFUSED'],
  ] as const
  for (const [status, code] of stops) {
    const fake = refusing({ path: '/cadernos/C2/folhas', status })
    assert.partialDeepStrictEqual(
      await withAccountTables(await tableReachOf(caderno, fake)),
      { kind: 'FAILED', code },
      String(status),
    )
  }
})

async function asked(marked: Parameters<typeof withAccountTables>[1]) {
  const paths: string[] = []
  const reach = await tableReachOf(caderno, cadernoFake())
  const found = await withAccountTables(
    {
      ...reach,
      send(request, a) {
        paths.push(request.path)
        return reach.send(request, a)
      },
    },
    marked,
  )
  return 'connector' in found ? { paths, found } : assert.fail(found.code)
}

test('com o lugar de cada marcada, só os lugares delas são pedidos, e só elas voltam', async () => {
  const run = await asked([{ source: 'C1_F2', place: 'C1' }, { source: 'NOTAS' }])
  assert.deepEqual(run.paths, [FIRST_PLACE])
  assert.deepEqual(sources(run.found), [...FIXED, 'C1_F2'])
  assert.deepEqual((await asked([{ source: 'NOTAS' }])).paths, [], 'only declared tables marked')
})

test('sem o lugar de uma marcada, ou sem nada marcado, a conta inteira é listada', async () => {
  for (const marked of [[{ source: 'C1_F2' }, { source: 'C2_F1', place: 'C2' }], [], undefined]) {
    const run = await asked(marked)
    assert.equal(run.paths.filter((path) => path === '/cadernos').length, 2)
    assert.deepEqual(sources(run.found), [...FIXED, 'C1_F1', 'C1_F2', 'C2_F1'])
  }
})

test('a lista devolve cada tabela achada com o nome e o lugar, para o Hub guardar', async () => {
  const { found } = await asked([{ source: 'C2_F1', place: 'C2' }])
  assert.deepEqual(found.found, [
    { id: 'C2_F1', name: 'Metas: 2026', input: { caderno: 'C2', folha: 'F1' }, place: 'C2' },
  ])
})

test('duas colunas que só diferem em maiúsculas não se leem', async () => {
  const fake = cadernoFake([
    {
      id: 'C1',
      nome: 'Iguais',
      folhas: [
        {
          ...sheet('F1'),
          colunas: ['linha', 'Nome', 'nome'].map((name) => ({
            name,
            type: 'text' as const,
            description: null,
          })),
        },
      ],
    },
  ])
  const found = await discoverTables(await listed(fake))
  assert.partialDeepStrictEqual(
    found.find(({ declaration }) => sourceOf(declaration) === 'C1_F1'),
    { columns: null, failed: { code: 'COPY_SOURCE_UNREADABLE' } },
  )
})

test('as colunas recusadas de uma tabela só a dão por sumida; o resto para com o código', async () => {
  async function first(status: number) {
    const reach = await listed(refusing({ path: '/colunas', status }))
    const found = await discoverTables(reach)
    return found.find(({ declaration }) => sourceOf(declaration) === 'C1_F1') ?? assert.fail()
  }
  const gone = await first(404)
  assert.equal(gone.columns, null)
  assert.equal(gone.failed, undefined)
  for (const [status, code] of [
    [401, 'COPY_SOURCE_NEEDS_REAUTH'],
    [503, 'COPY_SOURCE_UNREACHABLE'],
  ] as const)
    assert.partialDeepStrictEqual(await first(status), { columns: null, failed: { code } })
})

test('um erro de programa no declare chega como ele é, não como tabela que o conector não declara', async () => {
  const tables = caderno.tables ?? assert.fail()
  const account = tables.account ?? assert.fail()
  const broken: Connector = {
    ...caderno,
    tables: {
      ...tables,
      account: {
        ...account,
        declare() {
          throw new TypeError('a bug in declare')
        },
      },
    },
  }
  await assert.rejects(
    async () => withAccountTables(await tableReachOf(broken, cadernoFake())),
    TypeError,
  )
})

runConformance(caderno, cadernoFake())
