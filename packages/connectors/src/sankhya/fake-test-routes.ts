import { z } from 'zod'
import { ROW_CHANGES } from './fake-changes.ts'
import { json } from './fake-data.ts'
import type { EngineSwitches } from './fake-engine.ts'
import { databaseRoute } from './fake-engine.ts'
import type { PageSwitches } from './fake-pages.ts'
import { pagesRoute } from './fake-pages.ts'
import type { CopyTables } from './fake-tables.ts'

const TypeChange = z.object({
  coluna: z.string(),
  tipo: z.string().length(1),
  precisao: z.int().min(1).max(38).optional(),
  escala: z.int().min(0).max(38).optional(),
})

function notFound(): Response {
  return json({ code: 'NOT_FOUND' }, 404)
}

/** A column's declared type changed, as a Sankhya administrator changes a field in the dictionary. */
async function typeRoute(request: Request, table: string, tables: CopyTables) {
  const { coluna, tipo, precisao, escala } = TypeChange.parse(await request.json())
  const decimal =
    precisao === undefined || escala === undefined
      ? undefined
      : { precision: precisao, scale: escala }
  return tables.changeType(table, coluna, tipo, decimal)
    ? json({ tabela: table, coluna })
    : notFound()
}

const InDictionary = z.object({ tem: z.boolean() })

/** A table that the installation's dictionary does or does not list, as a Sankhya without it. */
async function dictionaryRoute(request: Request, table: string, tables: CopyTables) {
  const { tem } = InDictionary.parse(await request.json())
  return tables.inDictionary(table, tem) ? json({ tabela: table, tem }) : notFound()
}

function tableAnswer(changed: boolean, table: string): Response {
  return changed ? json({ tabela: table }) : notFound()
}

/** The routes that name a table; the others name a row. */
const TABLE_ROUTES = new Map<
  string,
  (request: Request, table: string, tables: CopyTables) => Response | Promise<Response>
>([
  ['tipo', typeRoute],
  ['dicionario', dictionaryRoute],
  ['esvaziar', (_request, table, tables) => tableAnswer(tables.empty(table), table)],
  ['devolver', (_request, table, tables) => tableAnswer(tables.refill(table), table)],
])

/** The double's own routes, which no real Sankhya has: a test changes a note, a price, a NF-e, the columns or a column's type, what a table holds or what its pages answer between two reads. */
export async function testRoute(
  request: Request,
  url: URL,
  tables: CopyTables,
  switches: PageSwitches & EngineSwitches,
): Promise<Response> {
  const [, , what = '', id] = url.pathname.split('/')
  if (request.method !== 'POST') return notFound()
  if (what === 'colunas' && id === undefined) return json({ coluna: tables.addColumn() })
  if (what === 'paginas') return pagesRoute(request, switches)
  if (what === 'banco') return databaseRoute(request, switches)
  const named = TABLE_ROUTES.get(what)
  if (named !== undefined) return named(request, id ?? '', tables)
  const change = ROW_CHANGES.get(what)
  const row = Number(id)
  if (change === undefined || !Number.isSafeInteger(row)) return notFound()
  return (await change(tables, row, request)) ? json({ id: row }) : notFound()
}
