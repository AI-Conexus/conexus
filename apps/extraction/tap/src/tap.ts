import { readFile, writeFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import type { Connector, TableColumn, TableReach, TableReadFailed } from '@conexus/connectors'
import {
  AccountRef,
  connectorOf,
  discoverTables,
  isAccountTable,
  isGone,
  lakeNameOf,
  sourceOf,
  tableFailureOf,
  tablePrefixOf,
  withAccountTables,
} from '@conexus/connectors'
import { z } from 'zod'
import type { TapFailure } from './messages.ts'
import { Catalog, catalogEntry, isSelected, TapState } from './messages.ts'
import type { RunTable } from './pass.ts'
import { readTable } from './pass.ts'
import { senderOf, sessionFor } from './source.ts'
import type { PassDeps } from './tries.ts'
import { tried } from './tries.ts'

const Config = z.object({
  connector: z.string().min(1),
  account: AccountRef.nullable().default(null),
  secret_path: z.string().min(1),
  result_path: z.string().min(1),
  start_date: z.iso.date().nullable().default(null),
  tables: z
    .array(
      z.object({
        source: z.string().min(1),
        name: z.string().regex(/^[a-z][a-z0-9_]{0,59}$/),
        whole: z.boolean(),
        // Kept when a table of the account was marked: the run asks only that place.
        place: z.string().min(1).optional(),
      }),
    )
    .default([]),
})
type Config = z.infer<typeof Config>

const Secret = z.record(z.string(), z.string())

/** `connectorOf`: the kit's registry, or the one connector a test runs. */
export type TapDeps = PassDeps &
  Readonly<{
    fetch: typeof fetch
    timeoutMs: number
    connectorOf: (id: string) => Connector | undefined
  }>

/** The deadline of one request to the source. singer-sdk's `RESTStream` takes 300 s and dlt 60 s; 120 s is a guess between those two, until a real copy measures the slowest page. */
export const REQUEST_TIMEOUT_MS = 120_000

const ABOUT = {
  name: 'tap-conexus',
  description: 'Reads the tables a Conexus connector declares, through the connector kit.',
  capabilities: ['about', 'catalog', 'discover', 'state'],
  settings: Object.keys(Config.shape),
}

async function jsonFile<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  return schema.parse(JSON.parse(await readFile(path, 'utf8')))
}

async function withReach(
  config: Config,
  deps: TapDeps,
  use: (reach: TableReach) => Promise<number>,
): Promise<number> {
  const connector = deps.connectorOf(config.connector)
  if (connector?.tables === undefined) throw new Error(`No tables of ${config.connector}`)
  const credential = await jsonFile(config.secret_path, Secret)
  const send = senderOf(connector, {
    fetch: deps.fetch,
    credential,
    now: deps.now,
    timeoutMs: deps.timeoutMs,
  })
  const session = sessionFor(connector, { credential, send, now: deps.now })
  const signal = new AbortController().signal
  try {
    const declared = { connector, session, send, account: { ref: config.account }, signal }
    // The account's own tables join the declared ones before a discovery or a run reads either.
    const reach = await tried(
      async () => {
        const found = await withAccountTables(declared, config.tables)
        return 'connector' in found ? { kind: 'FOUND' as const, reach: found } : found
      },
      deps,
      '',
    )
    return reach.kind === 'FOUND'
      ? await use(reach.reach)
      : await stopped(config, failureOf(reach, ''))
  } finally {
    await session.close(signal)
  }
}

async function columnsOf(reach: TableReach, connector: Connector, deps: TapDeps) {
  const signed = await tried(
    async () => {
      const token = await reach.session.token(reach.signal)
      return typeof token === 'string' ? { kind: 'SIGNED' as const } : tableFailureOf(token)
    },
    deps,
    '',
  )
  if (signed.kind === 'FAILED') return { kind: 'FAILED' as const, failure: signed }
  const listed = await tried(
    async () => {
      const found = await discoverTables({ ...reach, connector })
      const away = found.find(({ failed }) => failed?.code === 'COPY_SOURCE_UNREACHABLE')?.failed
      return away ?? { kind: 'FOUND' as const, found }
    },
    deps,
    '',
  )
  return listed.kind === 'FAILED' ? { kind: 'FAILED' as const, failure: listed } : listed
}

function failureOf(failed: TableReadFailed, table: string): TapFailure {
  return { code: failed.code, system: failed.system, table }
}

async function discover(config: Config, deps: TapDeps, reach: TableReach): Promise<number> {
  const listed = await columnsOf(reach, reach.connector, deps)
  if (listed.kind === 'FAILED') return stopped(config, failureOf(listed.failure, ''))
  const refused = listed.found.find(({ failed }) => failed !== undefined)?.failed
  if (refused !== undefined) return stopped(config, failureOf(refused, ''))
  const prefix = tablePrefixOf(reach.connector.id)
  const streams = listed.found.flatMap(({ declaration, columns }) =>
    columns === null
      ? []
      : [
          catalogEntry({
            stream: lakeNameOf(prefix, declaration.name),
            table: declaration,
            columns,
            declared: reach.connector.tables?.declared ?? [],
          }),
        ],
  )
  // Meltano 4.4.1 reads discovery line by line on asyncio's default 64 KiB limit (core/plugin/singer/tap.py:70).
  await deps.write(JSON.stringify({ streams }, null, 2))
  return 0
}

async function stopped(config: Config, failure: TapFailure): Promise<number> {
  await writeFile(config.result_path, JSON.stringify(failure))
  return 1
}

/** The selected tables, in the catalog's order; `table` is null for one the source no longer has, such as a table of the account it removed. */
function chosen(connector: Connector, catalog: Catalog, config: Config) {
  const declared = connector.tables?.declared ?? []
  return catalog.streams.filter(isSelected).map((entry) => {
    const table = declared.find((each) => sourceOf(each) === entry.table_name) ?? null
    const asked = config.tables.find((each) => each.source === entry.table_name)
    return { table, stream: asked?.name ?? entry.stream, whole: asked?.whole ?? false }
  })
}

/** How one table ended badly; `alone`: only this table of the account is gone, and the others go on. */
type Stumble = Readonly<{ failure: TapFailure; alone: boolean }>

async function copied(
  { table, ...chose }: ReturnType<typeof chosen>[number],
  found: Awaited<ReturnType<typeof discoverTables>>[number] | undefined,
  a: Readonly<{ reach: TableReach; state: TapState; startDate: string | null; deps: TapDeps }>,
): Promise<Stumble | null> {
  const columns: readonly TableColumn[] | null = found?.columns ?? null
  // A table the source no longer has stops like one its dictionary lacks: the code, never a throw.
  if (table === null || columns === null) {
    const failure: TapFailure =
      found?.failed === undefined
        ? { code: 'COPY_SOURCE_UNREADABLE', system: null, table: chose.stream }
        : failureOf(found.failed, chose.stream)
    const ofAccount = a.reach.connector.tables?.account !== undefined
    const gone = table === null || (isAccountTable(table) && found?.failed === undefined)
    return { failure, alone: ofAccount && gone }
  }
  const run: RunTable = { ...chose, table, columns }
  const { bookmarks } = a.state
  const failed = await readTable(a.reach, run, { bookmarks, startDate: a.startDate, deps: a.deps })
  if (failed === null) return null
  return {
    failure: failureOf(failed, chose.stream),
    alone: isAccountTable(table) && isGone(failed),
  }
}

async function sync(
  config: Config,
  a: Readonly<{ catalog: Catalog; state: TapState; deps: TapDeps; reach: TableReach }>,
): Promise<number> {
  const { reach } = a
  const tables = chosen(reach.connector, a.catalog, config)
  const first = tables[0]?.stream ?? ''
  const only = {
    ...reach.connector.tables,
    declared: tables.flatMap(({ table }) => (table === null ? [] : [table])),
  }
  const listed = await columnsOf(reach, { ...reach.connector, tables: only }, a.deps)
  if (listed.kind === 'FAILED') return stopped(config, failureOf(listed.failure, first))
  // A table of the account that is gone does not stop the others: the run says so at its end.
  let gone: TapFailure | null = null
  for (const chose of tables) {
    const found = listed.found.find(({ declaration }) => declaration === chose.table)
    const stumble = await copied(chose, found, {
      reach,
      state: a.state,
      startDate: config.start_date,
      deps: a.deps,
    })
    if (stumble === null) continue
    if (!stumble.alone) return stopped(config, stumble.failure)
    gone ??= stumble.failure
  }
  return gone === null ? 0 : stopped(config, gone)
}

export async function runTap(argv: readonly string[], deps: TapDeps): Promise<number> {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      about: { type: 'boolean' },
      discover: { type: 'boolean' },
      config: { type: 'string' },
      catalog: { type: 'string' },
      state: { type: 'string' },
    },
    strict: true,
  })
  if (values.about === true) {
    await deps.write(JSON.stringify(ABOUT))
    return 0
  }
  if (values.config === undefined) throw new Error('The tap needs --config')
  const config = await jsonFile(values.config, Config)
  if (values.discover === true)
    return withReach(config, deps, (reach) => discover(config, deps, reach))
  if (values.catalog === undefined) throw new Error('A run needs --catalog')
  const catalog = await jsonFile(values.catalog, Catalog)
  const state =
    values.state === undefined ? TapState.parse({}) : await jsonFile(values.state, TapState)
  return withReach(config, deps, (reach) => sync(config, { catalog, state, deps, reach }))
}

export function writeLine(line: string): Promise<void> {
  return new Promise((done) => {
    if (process.stdout.write(`${line}\n`)) done()
    else process.stdout.once('drain', done)
  })
}

if (import.meta.main)
  process.exitCode = await runTap(process.argv.slice(2), {
    fetch: globalThis.fetch,
    connectorOf,
    now: Date.now,
    sleep: (ms) => sleep(ms),
    random: Math.random,
    write: writeLine,
    log: (line) => {
      process.stderr.write(`${line}\n`)
    },
    timeoutMs: REQUEST_TIMEOUT_MS,
  })
