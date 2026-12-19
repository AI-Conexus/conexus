import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ListRead, TreatedColumn, TreatedTest } from '@conexus/connector-sdk'
import {
  clientCredentials,
  defineConnector,
  defineOperation,
  get,
  Rows,
  TableName,
  TreatedTestId,
} from '@conexus/connector-sdk'
import type { CredentialFake } from '@conexus/connector-sdk/testing'
import {
  assertDeletesColumns,
  assertDetailsRead,
  assertListsWalk,
  assertTreatedColumns,
} from '@conexus/connector-sdk/testing'
import { z } from 'zod'
import { armazem } from './test-connector.ts'
import { armazemFake } from './test-connector-fake.ts'
import { RECEIPT_DETAIL, recibo, withReceipts } from './test-connector-recibos.ts'

const FIXTURE_ROWS = 137
const FIRST_AT = Date.parse('2026-01-01T00:00:00.000Z')
const MINUTE = 60_000
/** The row each position of the double holds: an id and the instant it changed, with an offset. */
function rowOf(at: number) {
  return {
    id: `r${at}`,
    changed: new Date(FIRST_AT + at * MINUTE).toISOString().replace('Z', '-03:00'),
  }
}

const Body = z
  .object({
    items: z.array(z.record(z.string(), z.unknown())),
    total: z.int(),
    offset: z.int(),
    limit: z.int(),
  })
  .transform(({ items, total, offset, limit }) =>
    Rows.parse({ linhas: items, temMais: offset + limit < total, total }),
  )
const Asked = z.object({
  offset: z.number().int().min(0),
  limit: z.number().int().min(1).max(50),
  changedFrom: z.string().optional(),
})

const RIGHT: ListRead = {
  paging: { kind: 'OFFSET', offset: 'offset', limit: 'limit', max: 50, ceiling: null },
  changed: { input: 'changedFrom', field: 'changed' },
}
const SWAPPED: ListRead = {
  ...RIGHT,
  paging: { kind: 'OFFSET', offset: 'limit', limit: 'offset', max: 50, ceiling: null },
}

/** A connector of one list read over a double of 137 rows in memory, for the conformance of a declaration. */
function listingConnector(list: ListRead) {
  const things = defineOperation({
    id: 'things',
    class: 'read',
    subject: 'things',
    idempotent: true,
    summary: { 'pt-BR': 'Lista as coisas.', en: 'Lists the things.' },
    label: { 'pt-BR': 'Coisas', en: 'Things' },
    input: Asked,
    output: Body,
    list,
    probe: (): z.infer<typeof Asked> => ({ offset: 0, limit: 5 }),
    request: (input) =>
      get('/things', { offset: input.offset, limit: input.limit, changed_from: input.changedFrom }),
    answer: (answer) => ({ kind: 'OK', value: Body.parse(answer.body) }),
  })
  return defineConnector({
    id: 'listing',
    name: 'Listing',
    version: '1.0.0',
    origin: 'https://listing.test',
    auth: clientCredentials({
      credentialClass: 'SHAREABLE',
      fields: {
        key: {
          label: { 'pt-BR': 'Chave', en: 'Key' },
          maxLength: 40,
          help: {
            text: { 'pt-BR': 'A chave.', en: 'The key.' },
            url: 'https://listing.test/keys',
          },
          visible: false,
        },
      },
      token: { path: '/token', form: { key: { field: 'key' } }, headers: {} },
      answer: z.object({ access_token: z.string(), expires_in: z.int() }).transform((token) => ({
        accessToken: token.access_token,
        expiresInSeconds: token.expires_in,
      })),
    }),
    account: { kind: 'none' },
    category: { 'pt-BR': 'Teste', en: 'Test' },
    summary: { 'pt-BR': 'Um conector de teste.', en: 'A test connector.' },
    logo: '',
    perProject: 'one',
    subjects: { things: { 'pt-BR': 'Coisas', en: 'Things' } },
    operations: [things],
    callLimit: { countedBy: 'ACCOUNT' },
    check: things,
    numbers: 'DOUBLE',
    skill: { written: { content: '---\nname: listing\n---\nthings', references: {} } },
  })
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
}

/** How a double misbehaves while still answering in the shape the schema reads: it ignores `offset`, reports a total with a row missing, or answers an empty page after the first while saying more follows. */
type Plant = 'IGNORES_OFFSET' | 'DROPS_LAST' | 'EMPTY_AFTER_FIRST' | null

/** The double: `/token` gives a bearer, `/things` pages the 137 rows by `offset` and `limit`, and with `changed_from` only the rows changed since. */
function listingFake(plant: Plant = null): CredentialFake {
  return {
    credential: { key: 'invented-key' },
    serve: () => Promise.reject(new Error('the fixture double is never served')),
    handle: async (request) => {
      const url = new URL(request.url)
      if (url.pathname === '/token') return json({ access_token: 'bearer', expires_in: 3600 })
      const offset = plant === 'IGNORES_OFFSET' ? 0 : Number(url.searchParams.get('offset'))
      const limit = Number(url.searchParams.get('limit'))
      const since = url.searchParams.get('changed_from')
      const all = Array.from({ length: FIXTURE_ROWS }, (_, at) => rowOf(at)).filter(
        (row) => since === null || Date.parse(row.changed) >= Date.parse(since),
      )
      const held = plant === 'DROPS_LAST' ? all.slice(0, -1) : all
      const empty = plant === 'EMPTY_AFTER_FIRST' && offset > 0
      return json({
        items: empty ? [] : held.slice(offset, offset + limit),
        total: all.length,
        offset: Number(url.searchParams.get('offset')),
        limit,
      })
    },
  }
}

test('a conformidade anda pelo readTablePage todas as páginas do dublê de uma leitura de lista', async () => {
  await assertListsWalk(listingConnector(RIGHT), listingFake())
  await assert.rejects(
    assertListsWalk(listingConnector(SWAPPED), listingFake()),
    z.ZodError,
    'o tamanho e o deslocamento trocados: o esquema da leitura recusa o tamanho 0',
  )
  await assert.rejects(
    assertListsWalk(listingConnector(RIGHT), listingFake('IGNORES_OFFSET')),
    /repeats a row/,
    'um dublê que ignora o deslocamento repete as linhas da primeira página',
  )
  await assert.rejects(
    assertListsWalk(listingConnector(RIGHT), listingFake('DROPS_LAST')),
    /lacks rows/,
    'um total que não bate com as linhas entregues',
  )
  const requested: string[] = []
  const counting = listingFake('EMPTY_AFTER_FIRST')
  const handle = counting.handle
  await assert.rejects(
    assertListsWalk(listingConnector(RIGHT), {
      ...counting,
      handle: (request) => {
        requested.push(new URL(request.url).search)
        return handle(request)
      },
    }),
    /page 1: COPY_SOURCE_UNREACHABLE/,
    'uma página vazia depois da primeira não encerra a caminhada: ela falha, sem repetir a posição',
  )
  const things = requested.filter((search) => search.includes('limit=50'))
  assert.equal(new Set(things).size, things.length, 'nenhuma leitura repetida')
  assert.equal(
    things.filter((search) => search.includes('offset=50')).length,
    1,
    'a página vazia é lida uma vez e a caminhada para',
  )
  await assert.rejects(
    assertListsWalk(
      listingConnector({ ...RIGHT, changed: { input: 'changedFrom', field: 'ausente' } }),
      listingFake(),
    ),
    /carry/,
    'o campo de alteração que as linhas não trazem',
  )
})

function treating(
  table: string,
  columns: readonly TreatedColumn[],
  tests?: readonly TreatedTest[],
) {
  const tables = armazem.tables ?? assert.fail()
  const declared = tables.declared.map((each) =>
    each.name === table
      ? {
          ...each,
          treated: {
            description: { 'pt-BR': 'Um molde.', en: 'A mold.' },
            columns,
            ...(tests === undefined ? {} : { tests }),
          },
        }
      : each,
  )
  return defineConnector({ ...armazem, tables: { ...tables, declared } })
}

test('a conformidade recusa o molde que lê uma coluna que a gravação não tem, e o nome repetido ou fora do formato', async () => {
  const nota: TreatedColumn = { column: 'nunota', as: 'nunota', cast: 'KEEP' }
  function checked(columns: readonly TreatedColumn[], table = 'notas') {
    return assertTreatedColumns(treating(table, columns), armazemFake())
  }
  await checked([nota])
  await assert.rejects(
    checked([nota, { column: 'statusnfe', as: 'statusnfe', cast: 'KEEP' }]),
    /notas treats statusnfe, no column of its source/,
  )
  await assert.rejects(checked([{ ...nota, column: 'NUNOTA' }]), /NUNOTA, no column of its source/)
  await assert.rejects(checked([nota], 'financeiro'), /financeiro treats nunota, no column/)
  await assert.rejects(
    checked([nota, { column: 'codloja', as: 'nunota', cast: 'KEEP' }]),
    /two columns as nunota/,
  )
  for (const as of ['Nota', '1nota', 'nota"', ''])
    await assert.rejects(checked([{ ...nota, as }]), /no name of a column/, as)
})

test('a conformidade recusa o molde sem a coluna da chave, o teste fora do molde, a relação para tabela sem molde e o id repetido', async () => {
  const nota: TreatedColumn = { column: 'nunota', as: 'nota', cast: 'KEEP' }
  const loja: TreatedColumn = { column: 'codloja', as: 'loja', cast: 'KEEP' }
  function notNull(id: string, column: string): TreatedTest {
    return { id: TreatedTestId.parse(id), level: 'WARN', kind: 'NOT_NULL', column }
  }
  function relates(table: string): TreatedTest {
    return {
      id: TreatedTestId.parse('loja_existe'),
      level: 'WARN',
      kind: 'RELATIONSHIP',
      column: 'loja',
      to: { table: TableName.parse(table), column: 'nota' },
    }
  }
  function checked(columns: readonly TreatedColumn[], tests?: readonly TreatedTest[]) {
    return assertTreatedColumns(treating('notas', columns, tests), armazemFake())
  }
  await checked([nota, loja], [notNull('loja_cheia', 'loja'), relates('notas')])
  await assert.rejects(checked([loja]), /notas treats no column of its key NUNOTA/)
  await assert.rejects(
    checked([nota], [notNull('fora', 'loja')]),
    /notas tests loja, no column of its mold/,
  )
  await assert.rejects(
    checked([nota, loja], [relates('financeiro')]),
    /notas relates to financeiro, which has no mold/,
  )
  await assert.rejects(
    checked([nota, loja], [notNull('chave_unica', 'loja')]),
    /notas repeats the test chave_unica/,
  )
  await assert.rejects(
    checked([nota, loja], [notNull('igual', 'loja'), notNull('igual', 'nota')]),
    /notas repeats the test igual/,
  )
})

test('a conformidade recusa o detalhe sem from: a lista é lida antes de cada chave', async () => {
  await assertDetailsRead(withReceipts(), armazemFake())
  await assert.rejects(
    assertDetailsRead(
      withReceipts({ ...RECEIPT_DETAIL, operation: { ...recibo, from: [] } }),
      armazemFake(),
    ),
    /recibos reads each key by recibo, which reads no recibos/,
  )
})

test('a marca no dicionário: a conformidade recusa a marca de uma tabela descoberta numa coluna que o dicionário do dublê não tem', async () => {
  const tables = armazem.tables ?? assert.fail()
  function marked(column: string) {
    const declared = tables.declared.map((each) =>
      each.name === 'notas' ? { ...each, deletes: { kind: 'MARKED', column } as const } : each,
    )
    return defineConnector({ ...armazem, tables: { ...tables, declared } })
  }
  await assertDeletesColumns(marked('ALTERADO'), armazemFake())
  await assert.rejects(
    assertDeletesColumns(marked('CANCELADO'), armazemFake()),
    /notas lists no column CANCELADO/,
  )
})
