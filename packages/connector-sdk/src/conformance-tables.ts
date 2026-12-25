import assert from 'node:assert/strict'
import { z } from 'zod'
import type { Fake } from './conformance-session.ts'
import { answeredEach, answerOf, signIn } from './conformance-session.ts'
import type { Connector } from './definition.ts'
import type { ListRead, Operation } from './operation.ts'
import { listInputNames } from './operation.ts'
import { toRequest } from './request.ts'
import { Rows } from './rows.ts'
import type { ProviderSend } from './session.ts'
import { sessionOf } from './session.ts'
import type {
  DeclaredColumn,
  TableColumn,
  TableDeclaration,
  TableFilter,
  TableName,
  TablePosition,
  TableSendFailure,
} from './tables.ts'
import { defineTables, sourceOf } from './tables.ts'
import { withAccountTables } from './tables-account.ts'
import type { TableReach } from './tables-call.ts'
import { assertTablesDeclared } from './tables-declared.ts'
import { discoverTables, readTablePage } from './tables-read.ts'
import { moldTests } from './tables-treated.ts'
import { portugueseOf } from './text.ts'

/** The double's sender: the kit's request to its `handle`, the answer read as the connector declares its numbers. */
export function sendTo(connector: Connector, fake: Fake): ProviderSend<TableSendFailure> {
  return async (request, { token }) =>
    answerOf(await fake.handle(toRequest(connector, request, token)), connector.numbers)
}

/** A table read's reach into the double, signed in once: the token lives the whole test. */
export async function tableReachOf(
  connector: Connector,
  fake: Fake,
  signal: AbortSignal = AbortSignal.timeout(60_000),
): Promise<TableReach> {
  const signed = await signIn(connector, fake)
  if (signed === null) return assert.fail(`${connector.id} signs in to its double`)
  const session = sessionOf<Readonly<{ kind: 'AUTH_REFUSED' }>>(
    {
      held: { kind: 'TOKEN', token: signed.accessToken, expiresAt: Number.MAX_SAFE_INTEGER },
      open: async () => ({ kind: 'AUTH_REFUSED' }),
      end: async () => undefined,
    },
    Date.now,
  )
  return { connector, session, send: sendTo(connector, fake), account: signed.account, signal }
}

/** Every page of a table, to its end: the rows in page order, or the failure that stopped it. A table that declares no columns takes the ones its discovery read. */
export async function walkTable(
  reach: TableReach,
  table: TableDeclaration,
  filter: TableFilter = { kind: 'ALL' },
  discovered?: readonly TableColumn[],
): Promise<readonly Readonly<Record<string, string | null>>[]> {
  const columns =
    table.columns.kind === 'DECLARED'
      ? table.columns.columns.map(({ name, type, description }) => ({
          name,
          type,
          description: description === null ? null : portugueseOf(description),
        }))
      : (discovered ?? assert.fail(`${table.name} declares its columns for the walk`))
  const rows: Readonly<Record<string, string | null>>[] = []
  let after: TablePosition | null = null
  for (let pages = 0; pages < 1000; pages++) {
    const page = await readTablePage({ ...reach, table, columns, filter, after })
    if (page.kind === 'FAILED') return assert.fail(`${table.name} page ${pages}: ${page.code}`)
    rows.push(...page.rows)
    if (page.next === null) return rows
    after = page.next
  }
  return assert.fail(`${table.name} never ends its pages`)
}

/** The list read as a table of its probe's fixed input, one json column per field of its first row, and the change field as a timestamp. */
function walkDeclaration(
  operation: Operation<unknown, unknown>,
  list: ListRead,
  probe: unknown,
  first: Rows,
): TableDeclaration {
  const names = listInputNames(list)
  const fixed = Object.entries(
    z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).parse(probe),
  )
  const fields: DeclaredColumn[] = Object.keys(first.linhas[0] ?? {}).map((field, at) => ({
    name: `c${at}`,
    type: 'json',
    description: null,
    path: field,
  }))
  const changed: DeclaredColumn[] =
    list.changed === null
      ? []
      : [{ name: 'changed', type: 'timestamp', description: null, path: list.changed.field }]
  const [table] = defineTables({
    declared: [
      {
        name: 'walk',
        label: operation.label,
        description: { 'pt-BR': 'A caminhada da conformidade.', en: 'The conformance walk.' },
        group: operation.subject,
        source: {
          kind: 'OPERATION',
          operation: operation.id,
          input: Object.fromEntries(fixed.filter(([name]) => !names.includes(name))),
        },
        key: ['c0'],
        mode:
          list.changed === null
            ? { kind: 'FULL' }
            : { kind: 'CHANGED', column: 'changed', registry: true },
        deletes: { kind: 'WHOLE_READ' },
        history: false,
        columns: { kind: 'DECLARED', columns: [...fields, ...changed] },
      },
    ],
  }).declared
  return table ?? assert.fail(`${operation.id} as a table`)
}

function textOfRow(row: Readonly<Record<string, string | null>>): string {
  return JSON.stringify(row)
}

/** Each row of the double once, none missing and none repeated; with `changed`, a walk since an instant brings only the rows changed since. */
async function walkList(
  reach: TableReach,
  a: Readonly<{
    operation: Operation<unknown, unknown>
    list: ListRead
    probe: unknown
    first: Rows
  }>,
): Promise<void> {
  const { operation, list, first } = a
  if (first.linhas.length === 0) {
    assert.equal(first.total ?? 0, 0, `${operation.id} lacks rows the total counts`)
    return
  }
  const table = walkDeclaration(operation, list, a.probe, first)
  const all = await walkTable(reach, table)
  const texts = all.map(textOfRow)
  assert.equal(new Set(texts).size, texts.length, `${operation.id} repeats a row`)
  if (first.total !== undefined)
    assert.equal(texts.length, first.total, `${operation.id} lacks rows the total counts`)
  if (list.changed === null) return
  const instants = all.map((row) => Date.parse(row.changed ?? ''))
  assert.ok(instants.every(Number.isFinite), `${operation.id} rows carry ${list.changed.field}`)
  const since = new Date(Math.max(...instants)).toISOString()
  const later = all.filter((_, at) => (instants[at] ?? 0) >= Date.parse(since)).map(textOfRow)
  const asked = await walkTable(reach, table, { kind: 'SINCE', column: 'changed', after: since })
  assert.deepEqual(asked.map(textOfRow).sort(), later.sort(), `${operation.id} since`)
}

/**
 * What a table's deletes name is in the double's dictionary: each column of a removal list holding
 * the table's key, with that key column's type; a mark among the table's columns. A dictionary that
 * does not answer fails.
 */
export async function assertDeletesColumns(connector: Connector, fake: Fake): Promise<void> {
  if (!connector.tables?.declared.some(namesDiscovered)) return
  const found = await discoverTables(await tableReachOf(connector, fake))
  const tables = new Map(found.map((each) => [each.declaration.name, each]))
  function typeOf(table: TableName, column: string | undefined): string {
    const read = tables.get(table)?.columns?.find(({ name }) => name === column)
    return read?.type ?? assert.fail(`${table} lists no column ${column}`)
  }
  for (const { declaration } of found) {
    const { name, key, deletes } = declaration
    if (deletes.kind === 'MARKED' && namesDiscovered(declaration)) typeOf(name, deletes.column)
    if (deletes.kind !== 'LISTED') continue
    for (const [at, column] of deletes.key.entries())
      assert.equal(
        typeOf(deletes.list, column),
        typeOf(name, key[at]),
        `${deletes.list} holds in ${column} another type than ${name} has in ${key[at]}`,
      )
  }
}

/** A list's columns are always the dictionary's; a mark is only when the table discovers its columns, for the import checks a declared one. */
function namesDiscovered({ deletes, columns }: TableDeclaration): boolean {
  return deletes.kind === 'LISTED' || (deletes.kind === 'MARKED' && columns.kind === 'DISCOVERED')
}

const TREATED_NAME = /^[a-z][a-z0-9_]*$/

export async function assertTreatedColumns(connector: Connector, fake: Fake): Promise<void> {
  if (!connector.tables?.declared.some(({ treated }) => treated !== undefined)) return
  const molds = new Set(
    connector.tables.declared
      .filter(({ treated }) => treated !== undefined)
      .map(({ name }) => name),
  )
  for (const { declaration, columns } of await discoverTables(
    await tableReachOf(connector, fake),
  )) {
    const { name, treated } = declaration
    const source = new Set(columns?.map((column) => column.name.toLowerCase()))
    const names = new Set<string>()
    for (const { column, as } of treated?.columns ?? []) {
      assert.ok(source.has(column), `${name} treats ${column}, no column of its source`)
      assert.match(as, TREATED_NAME, `${name} treats ${column} as ${as}, no name of a column`)
      assert.ok(!names.has(as), `${name} treats two columns as ${as}`)
      names.add(as)
    }
    if (treated !== undefined) assertMoldTests(declaration, molds)
  }
}

/** A mold reads each column of its key, its tests name only its own columns, a relation goes to a table with a mold, and no id repeats. */
function assertMoldTests(declaration: TableDeclaration, molds: ReadonlySet<string>): void {
  const { name, key, treated } = declaration
  const read = new Set(treated?.columns.map(({ column }) => column.toLowerCase()))
  for (const column of key)
    assert.ok(read.has(column.toLowerCase()), `${name} treats no column of its key ${column}`)
  const as = new Set(treated?.columns.map((each) => each.as))
  const ids = new Set<string>()
  for (const test of moldTests(declaration)) {
    assert.ok(!ids.has(test.id), `${name} repeats the test ${test.id}`)
    ids.add(test.id)
    const columns = test.kind === 'UNIQUE' ? test.columns : [test.column]
    for (const column of columns)
      assert.ok(as.has(column), `${name} tests ${column}, no column of its mold`)
    if (test.kind === 'RELATIONSHIP')
      assert.ok(molds.has(test.to.table), `${name} relates to ${test.to.table}, which has no mold`)
  }
}

/** Each list read of the connector, every page of its double walked through `readTablePage`: a wrong paging declaration fails here. */
export async function assertListsWalk(connector: Connector, fake: Fake): Promise<void> {
  const reach = await tableReachOf(connector, fake)
  await answeredEach(connector, fake, async ({ operation, input, value }) => {
    if (operation.list !== undefined)
      await walkList(reach, {
        operation,
        list: operation.list,
        probe: input,
        first: Rows.parse(value),
      })
  })
}

/**
 * The account's own tables of the double: listed whole, each declaration one `defineConnector` would
 * take, named by the id it was found by, its columns asked of the account and every page walked.
 */
export async function assertAccountTables(connector: Connector, fake: Fake): Promise<void> {
  const fixed = connector.tables
  if (fixed?.account === undefined) return
  const reach = await withAccountTables(await tableReachOf(connector, fake))
  if (!('connector' in reach)) return assert.fail(`${connector.id} lists its tables: ${reach.code}`)
  assertTablesDeclared(reach.connector)
  const own = reach.connector.tables?.declared.slice(fixed.declared.length) ?? []
  assert.ok(own.length > 0, `${connector.id}'s double has a table of the account`)
  const discovered = await discoverTables(reach)
  for (const table of own) {
    const { source } = table
    assert.ok(
      source.kind === 'OPERATION' && source.id !== undefined,
      `${table.name} names the table it was found by`,
    )
    assert.equal(
      own.filter((each) => sourceOf(each) === sourceOf(table)).length,
      1,
      `${sourceOf(table)} is found once`,
    )
    const columns = discovered.find(({ declaration }) => declaration === table)?.columns
    await walkTable(reach, table, { kind: 'ALL' }, columns ?? assert.fail(`${table.name} columns`))
  }
}
