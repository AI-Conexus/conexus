import type { FailureCode, LakeTableSummary } from '@conexus/contracts'
import {
  FAILURES,
  getCompany,
  LAKE_LAYERS,
  listLakeFolders,
  listTreatedTableRuns,
  PROBLEM_MEDIA_TYPE,
  ProposedTreatment,
  readCompanyData,
  TreatedTable,
  TreatedTables,
  TreatmentModel,
  VersionView,
} from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { render } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { z } from 'zod'
import { Conexus, createConexus } from '../../main.tsx'
import { COMPANY, problemOf } from '../../platform/fixtures.ts'
import type { hubServer } from '../../platform/test-hub.tsx'
import { PEDIDOS, projectsRead } from '../../platform/test-hub.tsx'
import { mayOf } from '../../platform/test-may.ts'
import { catalogOf, tableViewOf } from '../catalog/test-catalog.ts'
import { connection, foldersOf, LAKE_TABLE_ID, lakeTable } from '../catalog/test-hub.tsx'
import { CATALOG } from '../catalog/test-sources.ts'
import type { FolderView, MoveAnswers } from './test-hub-moves.tsx'
import { moveHandlers } from './test-hub-moves.tsx'

export const LIST = `/${COMPANY.nickname}/data`
/** The Prata folder of the Sankhya, where `notas` sits. */
export const SANKHYA_FOLDER = `${LIST}/catalog?layer=silver&folder=sankhya`
export const MODEL_ID = '33333333-3333-4333-8333-333333333333'
export const NEW_ID = '44444444-4444-4444-8444-444444444444'
const HASH = 'a'.repeat(64)

export function version(fields: Record<string, unknown> = {}): VersionView {
  return VersionView.parse({
    number: 1,
    sql: 'select nunota\nfrom bronze.sankhya__notas',
    inputs: [{ layer: 'bronze', table: 'sankhya__notas' }],
    hash: HASH,
    tests: [],
    proposedBy: 'Ana Lima',
    proposedAt: '2026-11-25T17:00:00.000Z',
    approvedBy: null,
    approvedAt: null,
    ...fields,
  })
}

/** A version someone said yes to. */
export function bound(fields: Record<string, unknown> = {}): VersionView {
  return version({ approvedBy: 'Ana Lima', approvedAt: '2026-11-25T17:30:00.000Z', ...fields })
}

export function built(rows = 128_402, at = '2026-11-26T17:05:00.000Z') {
  return { status: 'BUILT', rows, at }
}

export function failed(failure: string, line: number | null = 3) {
  return { status: 'FAILED', failure, line, at: '2026-11-26T17:05:00.000Z' }
}

/** A table treated from the Sankhya's: Notas e pedidos, with its columns and nothing read it yet. */
export function notas(fields: Record<string, unknown> = {}): TreatedTable {
  return TreatedTable.parse({
    layer: 'silver',
    id: LAKE_TABLE_ID,
    name: 'sankhya__notas',
    label: { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' },
    connectionId: connection().id,
    description: { 'pt-BR': 'Notas fiscais do Sankhya', en: 'Sankhya invoices' },
    columns: [
      {
        name: 'nunota',
        type: { 'pt-BR': 'número', en: 'number' },
        description: { 'pt-BR': 'Chave da nota', en: 'Invoice key' },
      },
      { name: 'dtalter', type: { 'pt-BR': 'data e hora', en: 'date and time' }, description: null },
    ],
    readBy: [],
    created: { at: '2026-11-02T13:00:00.000Z', by: { name: 'Marina' } },
    lastRun: null,
    rows: null,
    bytes: null,
    tests: [],
    lastBuiltAt: null,
    ...fields,
  })
}

/** A treatment of the company: Venda, with nothing bound and no proposal until `fields` say so. */
export function venda(fields: Record<string, unknown> = {}): TreatedTable {
  return TreatedTable.parse({
    layer: 'gold',
    id: MODEL_ID,
    name: 'venda',
    description: 'O que conta como venda',
    active: null,
    proposal: null,
    readBy: [],
    created: { at: '2026-11-25T17:00:00.000Z', by: { name: 'Ana Lima' } },
    lastRun: null,
    rows: null,
    bytes: null,
    tests: [],
    lastBuiltAt: null,
    ...fields,
  })
}

export function listOf(fields: Record<string, unknown> = {}): TreatedTables {
  return TreatedTables.parse({ lake: 'CURRENT', lastRun: null, tables: [], ...fields })
}

/** A treatment as the Hub reads it; `active` and `proposal` follow the versions unless `fields` say otherwise. */
export function modelOf(
  fields: { versions?: VersionView[] } & Record<string, unknown> = {},
): TreatmentModel {
  const versions = fields.versions ?? []
  const [newest] = versions
  return TreatmentModel.parse({
    id: MODEL_ID,
    name: 'venda',
    description: 'O que conta como venda',
    versions,
    active: versions.find((one) => one.approvedAt !== null) ?? null,
    proposal: newest !== undefined && newest.approvedAt === null ? newest : null,
    ...fields,
  })
}

type Sent = { method: string; path: string; body: unknown }
type Answer = () => Response | undefined | Promise<Response | undefined>
type Answers = Partial<
  Record<'run' | 'stop' | 'propose' | 'version' | 'approve' | 'model' | 'list', Answer>
> &
  MoveAnswers

/** What a test holds on the Hub of the treatments, and changes while it runs. */
type View = FolderView & {
  models: Record<string, TreatmentModel>
  copied: LakeTableSummary[]
}

/** The Hub's refusal for a treatment failure, with the table or the place in the SQL it names. */
export function refused(code: FailureCode, extra: Record<string, unknown> = {}) {
  return HttpResponse.json(
    { ...problemOf(code), ...extra },
    { status: FAILURES[code].status, headers: { 'content-type': PROBLEM_MEDIA_TYPE } },
  )
}

const ROOT = `*/api/companies/${COMPANY.id}/data/treated`

function handlers(view: View, answers: Answers, sent: Sent[], reads: boolean) {
  async function record(request: Request, withBody: boolean) {
    sent.push({
      method: request.method,
      path: new URL(request.url).pathname,
      body: withBody ? await request.json() : undefined,
    })
  }
  return [
    // The Hub reads the treatments only to who may propose one (`readTreatment`), and answers the
    // rest as it answers a name it does not hold.
    http.get(ROOT, async () =>
      reads ? ((await answers.list?.()) ?? HttpResponse.json(view.list)) : refused('NOT_FOUND'),
    ),
    http.get(
      `${ROOT}/models/:modelId`,
      async ({ params }) =>
        (await answers.model?.()) ??
        (!reads || view.models[String(params.modelId)] === undefined
          ? refused('NOT_FOUND')
          : HttpResponse.json(view.models[String(params.modelId)])),
    ),
    http.post(`${ROOT}/models`, async ({ request }) => {
      await record(request, true)
      return (
        (await answers.propose?.()) ??
        HttpResponse.json(
          ProposedTreatment.parse({
            id: NEW_ID,
            name: 'venda',
            description: '',
            version: version(),
          }),
          { status: 201 },
        )
      )
    }),
    http.post(`${ROOT}/models/:modelId/versions`, async ({ request }) => {
      await record(request, true)
      return (
        (await answers.version?.()) ?? HttpResponse.json(version({ number: 2 }), { status: 201 })
      )
    }),
    http.post(`${ROOT}/models/:modelId/versions/:number/approve`, async ({ request }) => {
      await record(request, true)
      return (await answers.approve?.()) ?? HttpResponse.json(bound())
    }),
    http.post(`${ROOT}/run`, async ({ request }) => {
      await record(request, false)
      return (
        (await answers.run?.()) ??
        HttpResponse.json({ run: '55555555-5555-4555-8555-555555555555' }, { status: 202 })
      )
    }),
    http.post(`${ROOT}/run/stop`, async ({ request }) => {
      await record(request, false)
      return (await answers.stop?.()) ?? HttpResponse.json({ stopping: true }, { status: 202 })
    }),
  ]
}

function viewOf(fields: Partial<View> = {}): View {
  return { list: listOf(), models: {}, copied: [lakeTable()], ...fields }
}

/** The layers' folders, the catalog and the apps' tables of what `view` holds. */
function lakeReads(view: View, reads: boolean) {
  return [
    http.get(`*/api/companies/${COMPANY.id}/lake-layers/:layer/folders`, ({ params }) => {
      const layer = listLakeFolders.input.params.shape.layer.parse(params.layer)
      const tables =
        layer === 'bronze' ? view.copied : view.list.tables.filter((one) => one.layer === layer)
      return HttpResponse.json(
        foldersOf(
          tables.map((one) => one.name),
          view.made?.[layer],
        ),
      )
    }),
    http.get(`*/api/companies/${COMPANY.id}/lake-layers/:layer/tables/:table`, ({ params }) => {
      const layer = z.enum(LAKE_LAYERS).parse(params.layer)
      const treated = reads ? view.list : null
      const table = tableViewOf({ tables: view.copied, treated }, layer, String(params.table))
      return table === null ? refused('NOT_FOUND') : HttpResponse.json(table)
    }),
    http.get(`*/api/companies/${COMPANY.id}/app-tables`, () => HttpResponse.json({ apps: [] })),
    http.get(`*/api/companies/${COMPANY.id}/lake-catalog`, () =>
      HttpResponse.json(
        catalogOf({
          tables: view.copied,
          treated: reads ? view.list : null,
          made: view.made,
        }),
      ),
    ),
  ]
}

/** Opens `path` as a person of `role`, on a Hub that holds `view`; `sent` lists the writes it received and `history` is the address bar. */
export function openTreatment(
  server: ReturnType<typeof hubServer>,
  held: {
    view?: Partial<View>
    answers?: Answers
    path?: string
    role?: string
    may?: Partial<ReturnType<typeof mayOf>>
    rows?: Parameters<typeof readCompanyData.success.body.parse>[0]
    treatedRuns?: Parameters<typeof listTreatedTableRuns.success.body.parse>[0]
    /** The layer whose runs `treatedRuns` are; the table of another layer has none. Silver when absent. */
    treatedRunsLayer?: 'silver' | 'gold'
  } = {},
) {
  const view = viewOf(held.view)
  const sent: Sent[] = []
  const may = { ...mayOf(held.role ?? 'owner'), ...held.may }
  server.use(
    ...handlers(view, held.answers ?? {}, sent, may.proposeTreatment),
    ...moveHandlers(view, held.answers ?? {}, sent),
    ...lakeReads(view, may.proposeTreatment),
    http.get(`*/api/companies/${COMPANY.id}/connections`, () =>
      HttpResponse.json({ connectors: CATALOG, connections: [connection()], mayManage: true }),
    ),
    http.get(`*/api/companies/${COMPANY.id}/lake-tables`, () => HttpResponse.json(view.copied)),
    http.get(`*/api/companies/${COMPANY.id}`, () =>
      HttpResponse.json(
        getCompany.success.body.parse({
          company: COMPANY,
          role: held.role ?? 'owner',
          mayInviteAs: [],
          may,
        }),
      ),
    ),
    http.post(`*/api/companies/${COMPANY.id}/data/read`, () =>
      HttpResponse.json(
        readCompanyData.success.body.parse(
          held.rows ?? { kind: 'ROWS', columns: [], rows: [], more: false, copiedAt: null },
        ),
      ),
    ),
    http.get(`*/api/companies/${COMPANY.id}/lake-layers/:layer/tables/:table/runs`, ({ params }) =>
      may.proposeTreatment
        ? HttpResponse.json(
            listTreatedTableRuns.success.body.parse(
              params.layer === (held.treatedRunsLayer ?? 'silver') ? (held.treatedRuns ?? []) : [],
            ),
          )
        : refused('NOT_FOUND'),
    ),
    ...projectsRead({
      projects: [PEDIDOS],
      databaseReady: true,
      mayDelete: false,
      role: held.role ?? 'owner',
    }),
  )
  const history = createMemoryHistory({
    initialEntries: [held.path ?? `${LIST}/catalog?layer=silver`],
  })
  render(<Conexus conexus={createConexus(history)} />)
  return { view, sent, history }
}
