import type { Connection, LakeLayer } from '@conexus/contracts'
import {
  ConnectionId,
  LAKE_LAYERS,
  LakeRun,
  LakeTableId,
  LakeTableName,
  LakeTableSummary,
  ListedFolder,
  listCompanyAppTables,
  listConnections,
  listDataRuns,
  listLakeFolders,
  ModelRunView,
  readCompanyData,
  TreatedTables,
} from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { render } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { z } from 'zod'
import { Conexus, createConexus } from '../../main.tsx'
import { COMPANY } from '../../platform/fixtures.ts'
import type { hubServer } from '../../platform/test-hub.tsx'
import { PEDIDOS, projectsRead, refusal } from '../../platform/test-hub.tsx'
import { mayOf } from '../../platform/test-may.ts'
import { catalogOf, tableViewOf } from './test-catalog.ts'
import { CATALOG } from './test-sources.ts'

const MATRIZ = ConnectionId.parse('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')

/** A connection of the company, as the connections list shows it: the Matriz of the Sankhya. */
export function connection(fields: Partial<Connection> = {}): Connection {
  return listConnections.success.body.shape.connections.element.parse({
    id: MATRIZ,
    connector: 'sankhya',
    name: 'Matriz',
    slug: 'matriz',
    connectorVersion: '1',
    state: 'ACTIVE',
    linkedBy: null,
    linkedAt: '2026-11-01T12:00:00.000Z',
    testedAt: null,
    refusedAt: null,
    testedBy: null,
    account: null,
    database: null,
    ...fields,
  })
}

export const LAKE_TABLE_ID = '11111111-1111-4111-8111-111111111111'

/** A table of the lake as the Hub lists it: the Notas e pedidos of the Matriz, copied every 24 h, last round complete. */
export function lakeTable(fields: Record<string, unknown> = {}): LakeTableSummary {
  return LakeTableSummary.parse({
    id: LAKE_TABLE_ID,
    connection: { id: MATRIZ, name: 'Matriz', connector: 'sankhya' },
    name: 'sankhya__notas',
    label: { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' },
    description: { 'pt-BR': 'Cabeçalho das notas e pedidos', en: 'Invoice and order headers' },
    source: 'TGFCAB',
    mode: { kind: 'CHANGED', column: 'DTALTER', registry: false },
    interval: '24h',
    startDate: null,
    rows: 118402,
    bytes: 6_100_000,
    created: { at: '2026-11-02T13:00:00.000Z', by: { name: 'Marina' } },
    columns: [
      {
        name: 'NUNOTA',
        type: 'inteiro',
        description: { 'pt-BR': 'Chave da nota', en: 'Invoice key' },
      },
      { name: 'DTALTER', type: 'data e hora', description: null },
    ],
    lastRun: lakeRun({}),
    next: '2026-11-03T13:00:00.000Z',
    missing: null,
    ...fields,
  })
}

/** The lake's tables and its catalog, one table of each connection the company holds now. */
export function copiedReads(
  base: string,
  connections: () => readonly LakeTableSummary['connection'][],
) {
  return [
    http.get(`${base}/lake-tables`, () => HttpResponse.json(tableOfEach(connections()))),
    http.get(`${base}/lake-catalog`, () =>
      HttpResponse.json(catalogOf({ tables: tableOfEach(connections()) })),
    ),
  ]
}

const NO_RUNS_TODAY = listDataRuns.success.body.parse({
  day: '2026-12-09',
  runs: [],
  hours: Array.from({ length: 24 }, () => ({ ok: 0, failed: 0 })),
})

/** What a source's page reads beside the connection, empty: the day's runs and who read its data. */
export function sourcePageReads(base: string) {
  return [
    http.get(`${base}/data-runs`, () => HttpResponse.json(NO_RUNS_TODAY)),
    http.get(`${base}/connections/:connectionId/readers`, () => HttpResponse.json([])),
  ]
}

function tableOfEach(connections: readonly LakeTableSummary['connection'][]) {
  return connections.map(({ id, name, connector }) =>
    lakeTable({ connection: { id, name, connector } }),
  )
}

/** A round that ended complete, in the table's counts; `fields` turn it into any other outcome. */
export function lakeRun(fields: Record<string, unknown> = {}): LakeRun {
  return LakeRun.parse({
    id: '22222222-2222-4222-8222-222222222222',
    startedAt: '2026-11-02T13:00:00.000Z',
    endedAt: '2026-11-02T13:02:14.000Z',
    whole: false,
    attempt: 1,
    retryAt: null,
    outcome: 'COMPLETE',
    read: 118402,
    written: 118402,
    machine: null,
    stopping: false,
    stoppedBy: null,
    progress: null,
    hiddenTable: false,
    changedColumn: null,
    ...fields,
  })
}

/** The folders a layer's table names carry, each with the tables directly in it, as the Hub lists them; `made` adds empty ones. */
export function foldersOf(names: readonly string[], made: readonly string[] = []): ListedFolder[] {
  function above(name: string) {
    const levels = name.split('__').slice(0, -1)
    return levels.map((_, at) => levels.slice(0, at + 1).join('__'))
  }
  const paths = [...new Set([...made, ...[...made, ...names].flatMap(above)])].sort()
  return paths.map((path) =>
    ListedFolder.parse({ path, tables: names.filter((name) => above(name).at(-1) === path) }),
  )
}

/** What a test holds on the Hub of Dados: the connections, the lake's tables and each table's rounds, or another answer to a read. */
type Held = {
  appTables?: () => z.input<typeof listCompanyAppTables.success.body>
  connections?: Connection[]
  tables?: LakeTableSummary[]
  treated?: TreatedTables
  /** The treated tables a person who reads no treatment was granted; none unless given. */
  granted?: TreatedTables
  /** Another answer to the read of the treated tables. */
  treatedAnswer?: () => Response | undefined
  runs?: Record<string, LakeRun[]>
  /** The folders a person made in a layer, beside the ones its tables' names carry, and when. */
  made?: Partial<Record<LakeLayer, string[]>>
  madeAt?: string
  foldersAnswer?: () => Response | undefined
  answer?: () => Response | undefined
  lakeAnswer?: () => Response | undefined
  runsAnswer?: () => Response | undefined
  rows?: z.input<(typeof readCompanyData)['success']['body']>
}

/** A company whose lake treats and that has nothing treated yet. */
const NOTHING_TREATED = TreatedTables.parse({ lake: 'CURRENT', lastRun: null, tables: [] })

/** The treated and business tables of a lake that treats, with no run. */
export function treatedOf(tables: TreatedTables['tables']): TreatedTables {
  return TreatedTables.parse({ lake: 'CURRENT', lastRun: null, tables })
}

const COMPANY_ROOT = `/${COMPANY.nickname}`
export const LIST = `${COMPANY_ROOT}/data`
/** The Bronze folder of the Sankhya, where `lakeTable` sits. */
export const SANKHYA_FOLDER = `${LIST}/catalog?layer=bronze&folder=sankhya`

/** The lake's tables, its catalog and each layer's folders, as a person of `role` reads them. */
function lakeReads(held: Held, role: string) {
  return [
    http.get(
      `*/api/companies/${COMPANY.id}/lake-tables`,
      () => held.lakeAnswer?.() ?? HttpResponse.json(held.tables ?? []),
    ),
    // The Hub cuts the catalog by the person's reach: who proposes treatments here reads every table.
    http.get(
      `*/api/companies/${COMPANY.id}/lake-catalog`,
      () =>
        held.lakeAnswer?.() ??
        held.foldersAnswer?.() ??
        HttpResponse.json(
          catalogOf({
            ...held,
            treated: mayOf(role).proposeTreatment ? (held.treated ?? null) : (held.granted ?? null),
          }),
        ),
    ),
    http.get(`*/api/companies/${COMPANY.id}/lake-layers/:layer/tables/:table`, ({ params }) => {
      const layer = z.enum(LAKE_LAYERS).parse(params.layer)
      const treated = mayOf(role).proposeTreatment ? held.treated : held.granted
      const view = tableViewOf({ ...held, treated: treated ?? null }, layer, String(params.table))
      return held.lakeAnswer?.() ?? (view === null ? refusal('NOT_FOUND') : HttpResponse.json(view))
    }),
    http.get(`*/api/companies/${COMPANY.id}/lake-layers/:layer/folders`, ({ params }) => {
      const layer = listLakeFolders.input.params.shape.layer.parse(params.layer)
      const names =
        layer === 'bronze'
          ? (held.tables ?? []).map((table) => table.name)
          : (held.treated ?? NOTHING_TREATED).tables
              .filter((table) => table.layer === layer)
              .map((table) => table.name)
      return held.foldersAnswer?.() ?? HttpResponse.json(foldersOf(names, held.made?.[layer]))
    }),
  ]
}

/** Opens `path` as a person of `role`: the session, the company, the Projetos and the connections. */
export function openData(
  server: ReturnType<typeof hubServer>,
  held: Held,
  path: string,
  role = 'owner',
  projects = [PEDIDOS],
) {
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/app-tables`, () =>
      HttpResponse.json(
        listCompanyAppTables.success.body.parse(held.appTables?.() ?? { apps: [] }),
      ),
    ),
    http.get(
      `*/api/companies/${COMPANY.id}/connections`,
      () =>
        held.answer?.() ??
        HttpResponse.json({
          connectors: CATALOG,
          connections: held.connections ?? [connection()],
          mayManage: true,
        }),
    ),
    ...lakeReads(held, role),
    // The Hub lists the treated tables only to who reads the treatments (`readTreatment`).
    http.get(
      `*/api/companies/${COMPANY.id}/data/treated`,
      () =>
        held.treatedAnswer?.() ??
        (mayOf(role).proposeTreatment
          ? HttpResponse.json(held.treated ?? NOTHING_TREATED)
          : refusal('NOT_FOUND')),
    ),
    http.get(
      `*/api/companies/${COMPANY.id}/lake-tables/:tableId/runs`,
      ({ params }) =>
        held.runsAnswer?.() ?? HttpResponse.json(held.runs?.[String(params.tableId)] ?? []),
    ),
    http.post(`*/api/companies/${COMPANY.id}/data/read`, () =>
      HttpResponse.json(
        readCompanyData.success.body.parse(
          held.rows ?? { kind: 'ROWS', columns: [], rows: [], more: false, copiedAt: null },
        ),
      ),
    ),
    ...projectsRead({ projects, databaseReady: true, mayDelete: false, role }),
  )
  const history = createMemoryHistory({ initialEntries: [path] })
  render(<Conexus conexus={createConexus(history)} />)
  return history
}

/** A treated table as the list serves it, named after the first letter of its id. */
export function treatedTable(
  layer: 'silver' | 'gold',
  id: string,
  lastRun: unknown,
  lastBuiltAt = null,
) {
  const run = ModelRunView.nullable().parse(lastRun)
  return {
    layer,
    id: LakeTableId.parse(id),
    name: LakeTableName.parse(`sankhya__t${id.slice(0, 1)}`),
    label: { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' },
    connectionId: connection().id,
    description: { 'pt-BR': 'Notas tratadas', en: 'Treated invoices' },
    columns: [],
    readBy: [],
    created: { at: '2026-11-02T13:00:00.000Z', by: { name: 'Marina' } },
    ...{ lastRun: run, rows: run?.status === 'BUILT' ? run.rows : null, bytes: null },
    tests: [],
    lastBuiltAt,
    ...(layer === 'gold' ? { proposal: null, versions: [] } : {}),
  }
}
