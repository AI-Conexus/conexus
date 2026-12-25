// What stays and what goes when one file of an account is refused, and how a marked table is read
// again from its place without listing the account (#1876).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Connector, TableReach } from '@conexus/connector-sdk'
import { discoverTables, sourceOf, withAccountTables } from '@conexus/connector-sdk'
import type { CadernoFake, CadernoNotebook } from '@conexus/connector-sdk/testing'
import { caderno, cadernoFake, tableReachOf } from '@conexus/connector-sdk/testing'

async function listed(fake: CadernoFake): Promise<TableReach> {
  const reach = await withAccountTables(await tableReachOf(caderno, fake))
  return 'connector' in reach ? reach : assert.fail(reach.code)
}

function sheet(id: string): CadernoNotebook['folhas'][number] {
  return {
    id,
    nome: id,
    colunas: [{ name: 'linha', type: 'bigint', description: null }],
    linhas: [],
  }
}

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
  return (reach.connector.tables?.declared ?? []).map(sourceOf)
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
    {
      id: 'C2_F1',
      name: 'Metas: 2026',
      input: { caderno: 'C2', folha: 'F1' },
      place: 'C2',
      path: ['Metas', '2026'],
    },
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
