// The double of the invented notebooks: one account's notebooks, one per page of the list, behind
// the invented system's login.
import type { TableColumn } from './tables.ts'
import { armazemFake } from './test-connector-fake.ts'

export type CadernoSheet = Readonly<{
  id: string
  nome: string
  colunas: readonly TableColumn[]
  linhas: readonly Readonly<Record<string, unknown>>[]
  tabela?: string // the id the account gives the table; absent, the notebook's and the sheet's
  fora?: number // titled columns the columns read leaves out
}>

export type CadernoNotebook = Readonly<{
  id: string
  nome: string
  folhas: readonly CadernoSheet[]
}>

const COLUMNS: readonly TableColumn[] = [
  { name: 'linha', type: 'bigint', description: null },
  { name: 'produto', type: 'text', description: null },
  { name: 'preco', type: 'numeric', description: null },
]

/** An invented account: two notebooks, the first with two sheets. */
export const CONTA_UM: readonly CadernoNotebook[] = [
  {
    id: 'C1',
    nome: 'Preços',
    folhas: [
      {
        id: 'F1',
        nome: 'Atual',
        colunas: COLUMNS,
        linhas: [
          { linha: 2, produto: 'Pão', preco: '1.5' },
          { linha: 3, produto: 'Leite', preco: '4.25' },
        ],
      },
      {
        id: 'F2',
        nome: 'Antiga',
        colunas: COLUMNS,
        linhas: [{ linha: 2, produto: 'Pão', preco: '1.2' }],
      },
    ],
  },
  {
    id: 'C2',
    nome: 'Metas',
    folhas: [
      {
        id: 'F1',
        nome: '2026',
        colunas: [
          { name: 'linha', type: 'bigint', description: null },
          { name: 'meta', type: 'text', description: null },
        ],
        linhas: [{ linha: 2, meta: 'Abrir a loja nova' }],
      },
    ],
  },
]

/** Another invented account, with one notebook of its own. */
export const CONTA_DOIS: readonly CadernoNotebook[] = [
  {
    id: 'C3',
    nome: 'Estoque',
    folhas: [{ id: 'F1', nome: 'Loja', colunas: COLUMNS, linhas: [] }],
  },
]

function json(body: unknown): Response {
  return Response.json(body)
}

export function cadernoFake(account: readonly CadernoNotebook[] = CONTA_UM) {
  // endless: the list of notebooks answers a new next page forever
  const lists = { endless: false }
  function sheetOf(url: URL): CadernoSheet | undefined {
    const notebook = account.find(({ id }) => id === url.searchParams.get('caderno'))
    return notebook?.folhas.find(({ id }) => id === url.searchParams.get('folha'))
  }
  function places(url: URL): Response {
    const at = Number(url.searchParams.get('after') ?? 0)
    const last = at + 1 >= account.length
    const next = lists.endless || !last ? String(at + 1) : null
    return json({ places: account.slice(at, at + 1).map(({ id }) => id), next })
  }
  function sheetsOf(place: string): Response {
    const notebook = account.find(({ id }) => id === place)
    return json({
      tables: (notebook?.folhas ?? []).map((sheet) => ({
        id: sheet.tabela ?? `${notebook?.id}_${sheet.id}`,
        name: `${notebook?.nome}: ${sheet.nome}`,
        path: [notebook?.nome, sheet.nome],
        input: { caderno: notebook?.id, folha: sheet.id },
      })),
    })
  }
  function rowsOf(url: URL): Response {
    const rows = sheetOf(url)?.linhas ?? []
    const offset = Number(url.searchParams.get('offset'))
    const limit = Number(url.searchParams.get('limit'))
    return json({ items: rows.slice(offset, offset + limit), total: rows.length, offset, limit })
  }
  function route(url: URL): Response | undefined {
    if (url.pathname === '/cadernos') return places(url)
    const sheets = /^\/cadernos\/([^/]+)\/folhas$/.exec(url.pathname)
    if (sheets !== null) return sheetsOf(decodeURIComponent(sheets[1] ?? ''))
    if (url.pathname === '/colunas') {
      const { colunas = [], fora } = sheetOf(url) ?? {}
      return json({ columns: colunas, skipped: fora })
    }
    return url.pathname === '/linhas' ? rowsOf(url) : undefined
  }
  return { ...armazemFake(route), lists }
}

export type CadernoFake = ReturnType<typeof cadernoFake>
