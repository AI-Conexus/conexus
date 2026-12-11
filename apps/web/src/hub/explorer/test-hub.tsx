import type { CatalogTable, ReadAnswer } from '@conexus/hub-api'
import { describeCompanyData, readCompanyData } from '@conexus/hub-api'
import { createMemoryHistory } from '@tanstack/react-router'
import { render } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { Conexus, createConexus } from '../../main.tsx'
import { COMPANY } from '../../platform/fixtures.ts'
import type { hubServer } from '../../platform/test-hub.tsx'
import { PEDIDOS, projectsRead } from '../../platform/test-hub.tsx'

export const EXPLORER = `/companies/${COMPANY.id}/data/explorer`
const COPIED_AT = '2026-11-02T13:02:00.000Z'

export function catalogTable(
  area: CatalogTable['area'],
  name: string,
  label: string,
): CatalogTable {
  const table = `${area}.${name}`
  return { table, area, label, localizedLabel: null, columns: null, copiedAt: COPIED_AT }
}

export const NOTAS = catalogTable('bronze', 'sankhya__notas', 'Notas e pedidos')
export const VENDEDORES = catalogTable('bronze', 'sankhya__vendedores', 'Vendedores')
export const VENDA = catalogTable('gold', 'venda', 'Venda por mês')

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

type Asked = { kind: 'TABLE'; table: string } | { kind: 'QUERY'; sql: string }

/** The catalog of a person who reads `tables`. */
export function catalogRead(tables: CatalogTable[]) {
  return http.get(`*/api/companies/${COMPANY.id}/data/catalog`, () =>
    HttpResponse.json(
      describeCompanyData.success.body.parse({
        kind: 'CATALOG',
        systems: [],
        tables,
        dialect: 'TRINO',
      }),
    ),
  )
}

/** What a test holds on the Explorer's Hub: the person's tables and how it answers a read. */
type Held = {
  tables?: CatalogTable[]
  catalog?: () => Response | undefined
  read?: (asked: Asked) => ReadAnswer | Response | Promise<ReadAnswer | Response>
  role?: string
}

/** Opens `path` as a person of `role`; `asked` lists the reads the Hub received. */
export function openExplorer(
  server: ReturnType<typeof hubServer>,
  held: Held = {},
  path = EXPLORER,
) {
  const asked: Asked[] = []
  const role = held.role ?? 'owner'
  server.use(
    ...(held.catalog === undefined
      ? []
      : [http.get(`*/api/companies/${COMPANY.id}/data/catalog`, held.catalog)]),
    catalogRead(held.tables ?? [NOTAS, VENDEDORES, VENDA]),
    http.post(`*/api/companies/${COMPANY.id}/data/read`, async ({ request }) => {
      const body = readCompanyData.input.body.parse(await request.json())
      asked.push(body)
      const answer = (await held.read?.(body)) ?? rows()
      return answer instanceof Response
        ? answer
        : HttpResponse.json(readCompanyData.success.body.parse(answer))
    }),
    // Dados, where the Explorer link is, lists the lake's copies.
    http.get(`*/api/companies/${COMPANY.id}/lake-tables`, () => HttpResponse.json([])),
    http.get(`*/api/companies/${COMPANY.id}/data/treated`, () =>
      HttpResponse.json({ lake: 'CURRENT', lastRun: null, tables: [] }),
    ),
    http.get(`*/api/companies/${COMPANY.id}/lake-layers/:layer/folders`, () =>
      HttpResponse.json([]),
    ),
    http.get(`*/api/companies/${COMPANY.id}/data/saved-queries`, () =>
      HttpResponse.json({ queries: [] }),
    ),
    ...projectsRead({ projects: [PEDIDOS], databaseReady: true, mayDelete: false, role }),
  )
  const history = createMemoryHistory({ initialEntries: [path] })
  render(<Conexus conexus={createConexus(history)} />)
  return { asked, history }
}
