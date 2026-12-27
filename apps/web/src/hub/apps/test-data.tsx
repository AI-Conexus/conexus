import type { AppRows, AppTables } from '@conexus/contracts'
import { AppRows as RowsShape, AppTables as TablesShape } from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { render } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { Conexus, createConexus } from '../../main.tsx'
import { COMPANY } from '../../platform/fixtures.ts'
import { hubServer, PEDIDOS, projectsRead, refusal } from '../../platform/test-hub.tsx'

export const server = hubServer()
export const PROJECT = `/${COMPANY.nickname}/projects/${PEDIDOS.addressName}`
const API = `*/api/companies/${COMPANY.id}/projects/${PEDIDOS.id}`

export const TABLES: AppTables = TablesShape.parse({
  kind: 'TABLES',
  tables: [
    { name: 'anotacoes', rows: { kind: 'EXACT', rows: 37 } },
    { name: 'clientes', rows: { kind: 'EXACT', rows: 1284 } },
    { name: 'logs', rows: { kind: 'OVER' } },
    { name: 'metas', rows: { kind: 'EXACT', rows: 0 } },
    { name: 'sobras', rows: { kind: 'UNKNOWN' } },
  ],
})
export const LONG = 'x'.repeat(100)
const FIRST: AppRows = RowsShape.parse({
  columns: [{ name: 'id' }, { name: 'nome' }, { name: 'cidade' }],
  rows: [
    [
      { text: '1', cut: false },
      { text: 'Padaria Sol', cut: false },
      { text: LONG, cut: true },
    ],
    [{ text: '2', cut: false }, { text: 'Mercado Lua', cut: false }, null],
  ],
  next: { kind: 'MORE', page: 'NTA' },
})
const SECOND: AppRows = RowsShape.parse({
  columns: FIRST.columns,
  rows: [[{ text: '51', cut: false }, { text: 'Loja Mar', cut: false }, null]],
  next: { kind: 'END' },
})
const EMPTY: AppRows = RowsShape.parse({
  columns: [{ name: 'id' }, { name: 'meta' }],
  rows: [],
  next: { kind: 'END' },
})

export const asked: { table: string; page: string | null }[] = []

export type View = {
  tables: () => Response | AppTables
  rows?: (table: string, page: string | null) => Response | AppRows | Promise<Response | AppRows>
}

function answer(value: Response | AppTables | AppRows) {
  return value instanceof Response ? value : HttpResponse.json(value)
}

export function open(path: string, view: View, role = 'owner') {
  asked.length = 0
  server.use(
    ...projectsRead({ projects: [PEDIDOS], databaseReady: true, mayDelete: false, role }),
    http.get(`${API}/tables`, () => answer(view.tables())),
    http.get(`${API}/tables/:table/rows`, async ({ params, request }) => {
      const table = String(params.table)
      const page = new URL(request.url).searchParams.get('page')
      asked.push({ table, page })
      const rows = view.rows
      if (rows === undefined) return refusal('NOT_FOUND')
      return answer(await rows(table, page))
    }),
  )
  render(<Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [path] }))} />)
}

export function rowsOf(table: string, page: string | null) {
  if (table === 'metas') return EMPTY
  if (table !== 'clientes') return refusal('NOT_FOUND')
  return page === null ? FIRST : SECOND
}
