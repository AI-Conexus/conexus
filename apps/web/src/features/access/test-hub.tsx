import {
  LAKE_LAYERS,
  listConnections,
  listDataGrants,
  listLakeFolders,
  listTeams,
  setConnectionAccess,
  setLakeAccess,
} from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { Conexus, createConexus } from '../../main.tsx'
import { ANA, COMPANY } from '../../platform/fixtures.ts'
import type { hubServer } from '../../platform/test-hub.tsx'
import { companyRead, memberView, refusal, sessionRead } from '../../platform/test-hub.tsx'
import { KIT_SANKHYA } from '../../platform/test-kit.ts'
import { connection, lakeTable } from '../catalog/test-hub.tsx'
import { listOf, notas, venda } from '../transformation/test-hub.tsx'

// The Hub's answers for Configurações, Acessos: the targets, the systems, the lake by layer and
// folder, and the grants, which a write changes and the next read returns.

const BASE = `*/api/companies/${COMPANY.id}`
export const COMPRAS = 'c'.repeat(32)
export const GIL = {
  personId: 'person-gil',
  name: 'Gil Souza',
  email: 'gil@example.test',
  role: 'member',
}
export const BRUNO = {
  personId: 'person-bruno',
  name: 'Bruno Reis',
  email: 'bruno@example.test',
  role: 'member',
}
export const MATRIZ = connection()
export const NOTAS = lakeTable()

export type Grants = unknown[]

export type World = {
  teams?: unknown[]
  treated?: unknown[]
  folders?: Partial<Record<'bronze' | 'silver' | 'gold', { path: string; tables: string[] }[]>>
  /** Bruno is a member too. */
  bruno?: boolean
  /** The answer to each lake write, in order; past the list, 204. A write that passes is kept. */
  writes?: (() => Response)[]
}

const FOLDERS = {
  bronze: [{ path: 'sankhya', tables: ['sankhya__notas'] }],
  silver: [{ path: 'sankhya', tables: ['sankhya__notas'] }],
  gold: [],
}

// As the Hub does: a write over something its author did not see is refused (code C38).
function stale(standing: unknown, change: { from: unknown; set: unknown }) {
  const stands = JSON.stringify(standing)
  return stands !== JSON.stringify(change.set) && stands !== JSON.stringify(change.from)
}

/** The target's grants with the lake's changed layers, or a refusal. */
function lakeWritten(kept: { lake: object }, body: { from: object; set: object }) {
  const lake: Record<string, unknown> = { ...kept.lake }
  for (const [layer, set] of Object.entries(body.set)) {
    if (stale(lake[layer], { from: Object(body.from)[layer], set })) return undefined
    lake[layer] = set
  }
  return { ...kept, lake }
}

/** The target's grants with one connection changed, or a refusal. */
function connectionWritten(
  kept: { connections: { connectionId: string; access: unknown }[] },
  body: { connectionId: string; from: object; set: object },
) {
  const others = kept.connections.filter((one) => one.connectionId !== body.connectionId)
  const standing = kept.connections.find((one) => one.connectionId === body.connectionId)
  const change = { from: Object(body.from).access, set: Object(body.set).access }
  if (stale(standing?.access ?? { kind: 'NONE' }, change)) return undefined
  const changed = { connectionId: body.connectionId, access: change.set }
  return { ...kept, connections: [...others, changed] }
}

/** Answers each write and keeps it, so the next read of the grants returns it. */
function writesOn(stored: Grants, sent: [string, unknown][], answers: (() => Response)[]) {
  return async function write({ params, request }: { params: object; request: Request }) {
    const what = String(Object(params).what)
    const body = Object(await request.json())
    sent.push([what, body])
    const operation = what === 'lake' ? setLakeAccess : setConnectionAccess
    if (!operation.input.body.safeParse(body).success) return refusal('REQUEST_MALFORMED')
    const answer = (what === 'lake' ? answers.shift() : undefined)?.()
    if (answer !== undefined && !answer.ok) return answer
    const at = stored.findIndex((one) => JSON.stringify(Object(one).to) === JSON.stringify(body.to))
    const kept = at === -1 ? { to: body.to, connections: [], lake: NO_LAKE } : Object(stored[at])
    const next = what === 'lake' ? lakeWritten(kept, body) : connectionWritten(kept, body)
    if (next === undefined) return refusal('WRITE_STALE')
    stored.splice(at === -1 ? stored.length : at, at === -1 ? 0 : 1, next)
    return new HttpResponse(null, { status: 204 })
  }
}

export function accessHub(
  server: ReturnType<typeof hubServer>,
  role: string,
  grants: Grants | (() => Response) = [],
  apps: { projectId: string; name: string; connectionIds: string[]; tableIds: string[] }[] = [],
  world: World = {},
) {
  const sent: [string, unknown][] = []
  // Each lake write is kept, as the Hub would, and read back by the next listDataGrants.
  const stored = typeof grants === 'function' ? [] : [...grants]
  const write = writesOn(stored, sent, [...(world.writes ?? [])])
  server.use(
    sessionRead(() => ANA),
    ...companyRead({
      role,
      members: [
        memberView({ personId: ANA.id, name: ANA.name, email: ANA.email, role: 'owner' }),
        memberView(GIL),
        ...(world.bruno === true ? [memberView(BRUNO)] : []),
      ],
    }),
    http.get(`${BASE}/teams`, () =>
      HttpResponse.json(
        listTeams.success.body.parse({
          teams: world.teams ?? [{ id: COMPRAS, name: 'Compras', members: [] }],
        }),
      ),
    ),
    http.get(`${BASE}/lake-layers/:layer/folders`, ({ params }) => {
      const layer = LAKE_LAYERS.find((one) => one === params.layer) ?? 'bronze'
      return HttpResponse.json(
        listLakeFolders.success.body.parse(world.folders?.[layer] ?? FOLDERS[layer]),
      )
    }),
    http.get(`${BASE}/connections`, () =>
      HttpResponse.json(
        listConnections.success.body.parse({
          connectors: [KIT_SANKHYA],
          connections: [MATRIZ],
          mayManage: true,
        }),
      ),
    ),
    http.get(`${BASE}/lake-tables`, () => HttpResponse.json([NOTAS])),
    http.get(`${BASE}/data/treated`, () =>
      HttpResponse.json(listOf({ tables: world.treated ?? [notas(), venda()] })),
    ),
    http.get(`${BASE}/data-grants`, () =>
      typeof grants === 'function'
        ? grants()
        : HttpResponse.json(listDataGrants.success.body.parse({ targets: stored, apps })),
    ),
    http.put(`${BASE}/data-grants/:what`, write),
    http.patch(`${BASE}/data-grants/:what`, write),
  )
  return sent
}

export function openAccess(search = '') {
  const path = `/${COMPANY.nickname}/settings/access${search}`
  return render(
    <Conexus conexus={createConexus(createMemoryHistory({ initialEntries: [path] }))} />,
  )
}

export async function choose(label: string, option: string) {
  fireEvent.click(await screen.findByRole('combobox', { name: label }))
  const item = await screen.findByRole('option', { name: option })
  for (const event of [
    fireEvent.pointerDown,
    fireEvent.mouseDown,
    fireEvent.pointerUp,
    fireEvent.mouseUp,
    fireEvent.click,
  ])
    event(item)
}

export const NO_LAKE = {
  bronze: { kind: 'NONE' },
  silver: { kind: 'NONE' },
  gold: { kind: 'NONE' },
}

const PEDIDOS_ID = '55555555-5555-4555-8555-555555555555'
const METAS_ID = '66666666-6666-4666-8666-666666666666'

/** Prata with the folder vendas, its subfolder norte, and a table in each, beside the Sankhya's. */
export function vendasWorld(): Pick<World, 'treated' | 'folders'> {
  return {
    treated: [
      notas(),
      notas({
        id: PEDIDOS_ID,
        name: 'vendas__pedidos',
        label: { 'pt-BR': 'Pedidos', en: 'Orders' },
      }),
      notas({
        id: METAS_ID,
        name: 'vendas__norte__metas',
        label: { 'pt-BR': 'Metas', en: 'Targets' },
      }),
      venda(),
    ],
    folders: {
      silver: [
        { path: 'sankhya', tables: ['sankhya__notas'] },
        { path: 'vendas', tables: ['vendas__pedidos'] },
        { path: 'vendas__norte', tables: ['vendas__norte__metas'] },
      ],
    },
  }
}

/** The texts of every row on screen, one string each. */
export function rowTexts(): string[] {
  return screen.getAllByRole('row').map((row) => row.textContent ?? '')
}
