import type { LakeTableSummary, OwnQuery, ReadAnswer } from '@conexus/contracts'
import { listOwnQueries, readCompanyData, SavedQuery } from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { render } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { Conexus, createConexus } from '../../main.tsx'
import { COMPANY } from '../../platform/fixtures.ts'
import type { hubServer } from '../../platform/test-hub.tsx'
import { PEDIDOS, projectsRead } from '../../platform/test-hub.tsx'
import { catalogOf } from '../catalog/test-catalog.ts'
import { foldersOf, lakeTable } from '../catalog/test-hub.tsx'

export const QUERIES = `/${COMPANY.nickname}/data/queries`
const COPIED_AT = '2026-11-02T13:02:00.000Z'

/** A table of the lake the person reads, in the layer the catalog tree opens first. */
const NOTAS = lakeTable()
export const NOTAS_SQL = `bronze.${NOTAS.name}`

export function rows(fields: Partial<Extract<ReadAnswer, { kind: 'ROWS' }>> = {}): ReadAnswer {
  return {
    kind: 'ROWS',
    columns: [
      { name: 'apelido', type: 'varchar' },
      { name: 'total', type: 'double' },
    ],
    rows: [
      ['Ana', '10.5'],
      ['Bia', null],
    ],
    more: false,
    copiedAt: COPIED_AT,
    ...fields,
  }
}

/** A saved query of `owner`, as the Hub lists it to the person who asks. */
export function savedQuery(fields: {
  name: string
  sql?: string
  owner?: string
  mine?: boolean
  shared?: boolean
  at?: number
  createdAt?: string
}): SavedQuery {
  const at = fields.at ?? 1
  return SavedQuery.parse({
    id: `00000000-0000-4000-8000-00000000000${at}`,
    name: fields.name,
    sql: fields.sql ?? 'select 1',
    createdAt: fields.createdAt ?? '2026-12-10T12:00:00Z',
    owner: { id: 'person-ana', name: fields.owner ?? 'Ana Lima' },
    mine: fields.mine ?? true,
    shared: fields.shared ?? false,
  })
}

type Asked = { kind: 'TABLE'; table: string } | { kind: 'QUERY'; sql: string }

/** What a test holds on the Consultas Hub: the lake's tables and how it answers a read. */
type Held = {
  tables?: LakeTableSummary[]
  read?: (asked: Asked) => ReadAnswer | Response | Promise<ReadAnswer | Response>
  role?: string
  saved?: SavedQuery[]
  /** The person's own runs, read again after each Rodar. */
  recent?: () => OwnQuery[]
}

/** Opens `path` as a person of `role`; `asked` lists the reads the Hub received. */
export function openQueries(server: ReturnType<typeof hubServer>, held: Held = {}, path = QUERIES) {
  const asked: Asked[] = []
  const role = held.role ?? 'owner'
  server.use(
    http.post(`*/api/companies/${COMPANY.id}/data/read`, async ({ request }) => {
      const body = readCompanyData.input.body.parse(await request.json())
      asked.push(body)
      const answer = (await held.read?.(body)) ?? rows()
      return answer instanceof Response
        ? answer
        : HttpResponse.json(readCompanyData.success.body.parse(answer))
    }),
    // The catalog tree of the panel reads the lake's copies and the folders their names make.
    http.get(`*/api/companies/${COMPANY.id}/lake-tables`, () =>
      HttpResponse.json(held.tables ?? [NOTAS]),
    ),
    http.get(`*/api/companies/${COMPANY.id}/lake-catalog`, () =>
      HttpResponse.json(catalogOf({ tables: held.tables ?? [NOTAS] })),
    ),
    http.get(`*/api/companies/${COMPANY.id}/data/treated`, () =>
      HttpResponse.json({ lake: 'CURRENT', lastRun: null, tables: [] }),
    ),
    http.get(`*/api/companies/${COMPANY.id}/lake-layers/:layer/folders`, ({ params }) =>
      HttpResponse.json(
        params.layer === 'bronze'
          ? foldersOf((held.tables ?? [NOTAS]).map((table) => table.name))
          : [],
      ),
    ),
    http.get(`*/api/companies/${COMPANY.id}/data/saved-queries`, () =>
      HttpResponse.json({ queries: held.saved ?? [] }),
    ),
    http.get(`*/api/companies/${COMPANY.id}/data-reads/own-queries`, () =>
      HttpResponse.json(listOwnQueries.success.body.parse(held.recent?.() ?? [])),
    ),
    ...projectsRead({ projects: [PEDIDOS], databaseReady: true, mayDelete: false, role }),
  )
  const history = createMemoryHistory({ initialEntries: [path] })
  render(<Conexus conexus={createConexus(history)} />)
  return { asked, history }
}
