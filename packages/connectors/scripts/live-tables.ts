// The tables of the proof: each declared one copied whole through the kit's own table read, and
// counted as the lake keeps it.
import type { ProviderRequest, TableDeclaration, TableReach } from '@conexus/connectors'
import {
  discoverTables,
  portugueseOf,
  readTablePage,
  sessionOf,
  withAccountTables,
} from '@conexus/connectors'
import type { Reading, Stop } from './live-session.ts'
import { DEADLINE_MS, send, step } from './live-session.ts'

export type TableSeen = Readonly<{
  part: 'table'
  name: string
  label: string
  stop: Stop | null
  rows: number
  clashed: boolean
}>

const MOST_PAGES = 1000

/** One row as the lake keeps it: one a key, and every row of a table with no key. */
function keptAs(
  kept: Map<string, string>,
  key: TableDeclaration['key'],
  row: Readonly<Record<string, unknown>>,
): 'NEW' | 'AGAIN' | 'CHANGED' {
  if (key.length === 0) return 'NEW'
  const id = JSON.stringify(key.map((column) => row[column]))
  const whole = JSON.stringify(row)
  const held = kept.get(id)
  kept.set(id, whole)
  if (held === undefined) return 'NEW'
  return held === whole ? 'AGAIN' : 'CHANGED'
}

/**
 * A table read whole, counted as the lake keeps it. A page may bring a row again; the same key with
 * other values is what the copy would lose.
 */
async function walk(
  reach: TableReach,
  table: TableDeclaration,
  columns: NonNullable<Awaited<ReturnType<typeof discoverTables>>[number]['columns']>,
): Promise<Readonly<{ stop: Stop | null; rows: number; clashed: boolean }>> {
  const kept = new Map<string, string>()
  let rows = 0
  let clashed = false
  let after: Parameters<typeof readTablePage>[0]['after'] = null
  for (let pages = 0; pages < MOST_PAGES; pages++) {
    const page = await readTablePage({ ...reach, table, columns, filter: { kind: 'ALL' }, after })
    if (page.kind === 'FAILED')
      return { stop: { code: page.code, status: page.system?.status ?? null }, rows, clashed }
    for (const row of page.rows) {
      const as = keptAs(kept, table.key, row)
      if (as === 'NEW') rows += 1
      clashed ||= as === 'CHANGED'
    }
    if (page.next === null) return { stop: null, rows, clashed }
    after = page.next
  }
  return { stop: { code: 'NEVER_ENDS', status: null }, rows, clashed }
}

/** The line of the account's own list, when it gives no table to walk. */
function accountLine(stop: Stop | null): TableSeen {
  const label = 'tabelas da conta'
  return { part: 'table', name: 'da-conta', label, stop, rows: 0, clashed: false }
}

/** Every declared table and every table of the account, copied whole through the kit's own read. */
export async function tables({ connector, deps, signed }: Reading): Promise<readonly TableSeen[]> {
  if (connector.tables === undefined) return []
  let asked = 0
  const reach: TableReach = {
    connector,
    account: { ref: signed.ref },
    signal: AbortSignal.timeout(MOST_PAGES * DEADLINE_MS),
    session: sessionOf<Readonly<{ kind: 'AUTH_REFUSED' }>>(
      {
        held: { kind: 'TOKEN', token: signed.token, expiresAt: Number.MAX_SAFE_INTEGER },
        open: async () => ({ kind: 'AUTH_REFUSED' }),
        end: async () => undefined,
      },
      () => deps.now().getTime(),
    ),
    async send(request: ProviderRequest, { token }) {
      const answer = await send(connector, deps, request, token)
      asked += 1
      deps.keep(`table-${asked}`, answer)
      return answer
    },
  }
  const own = await step<Awaited<ReturnType<typeof withAccountTables>> | Stop>(
    () => withAccountTables(reach),
    (stop) => stop,
  )
  if (!('connector' in own)) {
    const status = 'system' in own ? (own.system?.status ?? null) : own.status
    const stop = { code: own.code, status }
    return [...unread(connector, stop), accountLine(stop)]
  }
  const found = await copies(own)
  const added = own.connector.tables?.declared.length !== connector.tables.declared.length
  return connector.tables.account === undefined || added ? found : [...found, accountLine(null)]
}

/** Each declared table of a connector the reads could not list. */
function unread(connector: Reading['connector'], stop: Stop): readonly TableSeen[] {
  return (connector.tables?.declared ?? []).map(({ name, label }) => ({
    part: 'table',
    name,
    label: portugueseOf(label),
    stop,
    rows: 0,
    clashed: false,
  }))
}

async function copies(reach: TableReach): Promise<readonly TableSeen[]> {
  const listed = await step<Awaited<ReturnType<typeof discoverTables>> | Stop>(
    () => discoverTables(reach),
    (stop) => stop,
  )
  if ('code' in listed) return unread(reach.connector, listed)
  const found: TableSeen[] = []
  for (const { declaration, columns, failed } of listed) {
    const seen = {
      part: 'table',
      name: declaration.name,
      label: portugueseOf(declaration.label),
    } as const
    if (columns === null) {
      const stop = { code: failed?.code ?? 'NOT_IN_SOURCE', status: failed?.system?.status ?? null }
      found.push({ ...seen, stop, rows: 0, clashed: false })
      continue
    }
    const copied = await step(
      () => walk(reach, declaration, columns),
      (stop) => ({ stop, rows: 0, clashed: false }),
    )
    found.push({ ...seen, ...copied })
  }
  return found
}
