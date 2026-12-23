import type { Connection, ConnectionNote, ConnectorEntry, TestResult } from '@conexus/hub-api'
import {
  ATTEMPT_KEY_HEADER,
  ConnectionDetail,
  ConnectionLink,
  ConnectionList,
  LakeTablesOfConnection,
  listProjects,
  RunLakeCopyAnswer,
  SetLakeCopy,
  StopLakeCopyRunAnswer,
} from '@conexus/hub-api'
import { createMemoryHistory } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { HttpHandler } from 'msw'
import { HttpResponse, http } from 'msw'
import { expect } from 'vitest'
import { z } from 'zod'
import { Conexus, createConexus } from '../../main.tsx'
import { ANA, COMPANY } from '../../platform/fixtures.ts'
import type { hubServer } from '../../platform/test-hub.tsx'
import { companyRead, memberView, refusal, sessionRead } from '../../platform/test-hub.tsx'
import { connectionOf, SANKHYA, workingOf } from './utils/test-fixtures.ts'
import type { LakeView } from './utils/test-lake-fixtures.ts'
import { applied, NO_LAKE, RUNNING_ROUND, stopOpenRound } from './utils/test-lake-fixtures.ts'

const LinkBody = z.object({ name: z.string() })
const BASE = `*/api/companies/${COMPANY.id}`
/** Where the Hub sends the person to authorize: the provider's address. */
export const AUTHORIZE_URL = 'https://auth.example.test/authorize?state=x'

/** What the Hub holds of the company's connections; a write changes it, a read shows it. */
import { lakeTable } from '../copies/test-hub.tsx'

export type View = {
  connections: Connection[]
  mayManage: boolean
  role?: 'owner' | 'admin' | 'member'
  connectors?: ConnectorEntry[]
  notes?: ConnectionNote[]
  /** The lake the Hub holds for the company's connections; none copies by default. */
  lake?: LakeView['lake']
  linkAddress?: string
}

type Sent = { method: string; path: string; body: unknown; attemptKey: string | null }

/** A reply that replaces the Hub's usual answer to a write; nothing is kept when it is a failure. */
export type Answers = LakeAnswers &
  Partial<
    Record<'link' | 'test' | 'unlink' | 'start' | 'end' | 'reconnect', () => Response | undefined>
  >

function reads(view: View): HttpHandler[] {
  return [
    // The person reads one copied table of each connection, so its source in Dados is theirs.
    http.get(`${BASE}/lake-tables`, () =>
      HttpResponse.json(
        view.connections.map(({ id, name, connector }) =>
          lakeTable({ connection: { id, name, connector } }),
        ),
      ),
    ),
    sessionRead(() => ANA),
    ...companyRead({
      role: view.role ?? (view.mayManage ? 'owner' : 'member'),
      members: [memberView({ ...ANA, personId: ANA.id, role: 'owner' })],
    }),
    http.get(`${BASE}/projects`, () =>
      HttpResponse.json(
        listProjects.success.body.parse({
          projects: [],
          next: { kind: 'END' },
          databaseReady: true,
        }),
      ),
    ),
    http.get(`${BASE}/connections`, () =>
      HttpResponse.json(
        ConnectionList.parse({
          connectors: view.connectors ?? [SANKHYA],
          connections: view.connections,
          mayManage: view.mayManage,
        }),
      ),
    ),
    http.get(`${BASE}/connections/:connectionId`, ({ params }) => {
      const connection = view.connections.find((one) => one.id === params.connectionId)
      if (!connection) return refusal('CONNECTION_NOT_FOUND')
      return HttpResponse.json(ConnectionDetail.parse({ connection, notes: view.notes ?? [] }))
    }),
  ]
}

function signInWrites(
  view: View,
  note: (request: Request) => Promise<unknown>,
  answers: Answers,
): HttpHandler[] {
  return [
    http.post(`${BASE}/connection-sign-ins`, async ({ request }) => {
      await note(request)
      return answers.start?.() ?? HttpResponse.json({ url: AUTHORIZE_URL }, { status: 201 })
    }),
    http.post(`${BASE}/connection-sign-ins/:signInId`, async ({ request }) => {
      await note(request)
      const replaced = answers.end?.()
      if (replaced) return replaced
      const connection = connectionOf({
        connector: 'mercado-livre',
        account: { label: 'PADARIASOL' },
      })
      view.connections.push(connection)
      return HttpResponse.json({ result: 'LINKED', connection })
    }),
    http.put(`${BASE}/connections/:connectionId/credential`, async ({ request, params }) => {
      await note(request)
      const replaced = answers.reconnect?.()
      if (replaced) return replaced
      const found = view.connections.find((one) => one.id === params.connectionId) ?? connectionOf()
      const connection = { ...found, state: 'NEW' as const, testedAt: null, testedBy: null }
      view.connections = view.connections.map((one) =>
        one.id === connection.id ? connection : one,
      )
      return HttpResponse.json({ connection })
    }),
  ]
}

/** The lake the Hub holds, which a write of the copy changes in the view it came from. */
function lakeOf(view: View): LakeView & { lake: NonNullable<View['lake']> } {
  view.lake ??= NO_LAKE
  return {
    get lake() {
      return view.lake ?? NO_LAKE
    },
    set lake(next) {
      view.lake = next
    },
    linkAddress: view.linkAddress,
  }
}

type LakeAnswers = Partial<
  Record<'lake' | 'copy' | 'run' | 'stop' | 'link', () => Response | undefined>
>

/** The Hub's lake routes of one connection: the read, the one `PUT` that sets the copy, the run, its stop and the link. */
function lakeHandlers(
  view: LakeView,
  note: (request: Request) => Promise<unknown>,
  answers: LakeAnswers,
): HttpHandler[] {
  return [
    http.get(`${BASE}/connections/:connectionId/lake-tables`, () => {
      return answers.lake?.() ?? HttpResponse.json(view.lake)
    }),
    http.put(`${BASE}/connections/:connectionId/lake-copy`, async ({ request }) => {
      const body = await note(request)
      const replaced = answers.copy?.()
      if (replaced) return replaced
      applied(view, SetLakeCopy.parse(body))
      return HttpResponse.json(view.lake)
    }),
    http.post(`${BASE}/connections/:connectionId/lake-copy/run`, async ({ request }) => {
      await note(request)
      const replaced = answers.run?.()
      if (replaced) return replaced
      if (view.lake.lastRun?.outcome === 'RUNNING') {
        return HttpResponse.json(RunLakeCopyAnswer.parse({ already: true }), { status: 200 })
      }
      view.lake = LakeTablesOfConnection.parse({ ...view.lake, lastRun: RUNNING_ROUND })
      return HttpResponse.json(RunLakeCopyAnswer.parse({ already: false }), { status: 202 })
    }),
    http.post(`${BASE}/connections/:connectionId/lake-copy/run/stop`, async ({ request }) => {
      await note(request)
      const replaced = answers.stop?.()
      if (replaced) return replaced
      const stopping = stopOpenRound(view)
      const answer = StopLakeCopyRunAnswer.parse({ stopping })
      return HttpResponse.json(answer, { status: stopping ? 202 : 200 })
    }),
    http.post(`${BASE}/connection-links`, async ({ request }) => {
      const body = LinkBody.parse(await note(request))
      const refused = answers.link?.()
      if (refused) return refused
      if (body.name.trim() === '') return refusal('CONNECTION_NAME_INVALID')
      return HttpResponse.json(
        ConnectionLink.parse({
          url: view.linkAddress ?? 'https://hub.example.test/connection-links/segredo',
          expiresAt: '2026-11-24T14:32:00.000Z',
        }),
        { status: 201 },
      )
    }),
  ]
}

function writes(
  view: View,
  sent: Sent[],
  answers: Answers,
  result: (connection: Connection) => TestResult,
): HttpHandler[] {
  async function note(request: Request) {
    const text = await request.text()
    const body: unknown = text === '' ? undefined : JSON.parse(text)
    sent.push({
      method: request.method,
      path: new URL(request.url).pathname,
      body,
      attemptKey: request.headers.get(ATTEMPT_KEY_HEADER),
    })
    return body
  }
  return [
    http.post(`${BASE}/connections`, async ({ request }) => {
      const body = await note(request)
      const replaced = answers.link?.()
      if (replaced) return replaced
      const { name } = z.object({ name: z.string() }).parse(body)
      const connection = connectionOf({ name })
      view.connections.push(connection)
      return HttpResponse.json({ connection }, { status: 201 })
    }),
    http.post(`${BASE}/connections/:connectionId/test`, async ({ request, params }) => {
      await note(request)
      const replaced = answers.test?.()
      if (replaced) return replaced
      const tested = result(
        view.connections.find((one) => one.id === params.connectionId) ?? connectionOf(),
      )
      view.connections = view.connections.map((one) =>
        one.id === params.connectionId ? { ...one, ...tested.connection } : one,
      )
      return HttpResponse.json(tested)
    }),
    ...signInWrites(view, note, answers),
    ...lakeHandlers(lakeOf(view), note, answers),
    http.delete(`${BASE}/connections/:connectionId`, async ({ request, params }) => {
      await note(request)
      const replaced = answers.unlink?.()
      if (replaced) return replaced
      view.connections = view.connections.filter((one) => one.id !== params.connectionId)
      return HttpResponse.json({ revocation: 'NONE' })
    }),
  ]
}

/**
 * The Hub as Ana sees the company's connections; `sent` lists the writes it received. A Testar
 * answers with `result(connection)`, working unless the test says otherwise.
 */
export function connectionsHub(
  view: View,
  answers: Answers = {},
  result: (connection: Connection) => TestResult = workingOf,
) {
  const sent: Sent[] = []
  return { sent, handlers: [...reads(view), ...writes(view, sent, answers, result)] }
}

export const PAGE = `/${COMPANY.nickname}/integrations`
export function pageOf(connection: Connection) {
  return `${PAGE}/${connection.slug}`
}
/** The connection's page in Dados > Fontes, with its tables and last copies. */
export function sourceOf(connection: Connection) {
  return `/${COMPANY.nickname}/data/sources/${connection.slug}`
}
export const SECRETS = {
  'Client ID': 'id-plantado-1',
  'Client Secret': 'segredo-plantado-2',
  'X-Token': 'token-plantado-3',
}

export function viewOf(fields: Partial<View> = {}): View {
  return { connections: [], mayManage: true, ...fields }
}

/** Shows the app at `path`. */
export function mount(path: string) {
  const conexus = createConexus(createMemoryHistory({ initialEntries: [path] }))
  render(<Conexus conexus={conexus} />)
  return conexus.router
}

/** Opens `path` (the list unless told) on the Hub of `view`; returns the writes it received. */
export function openIntegrations(
  server: ReturnType<typeof hubServer>,
  view: View = viewOf(),
  answers: Answers = {},
  path: string = PAGE,
) {
  const hub = connectionsHub(view, answers)
  server.use(...hub.handlers)
  mount(path)
  return hub.sent
}

export function fill(name?: string) {
  for (const [label, value] of Object.entries(SECRETS)) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  }
  if (name !== undefined) {
    fireEvent.change(screen.getByLabelText('Nome da ligação'), { target: { value: name } })
  }
}

/** Opens the window "Ligar" of the first connector (the catalog's Sankhya). */
export async function openForm(name = 'Ligar Sankhya') {
  fireEvent.click(await screen.findByRole('button', { name }))
  return screen.findByRole('dialog', { name })
}

/** Opens a select and picks the option the person reads. */
export async function choose(trigger: HTMLElement, name: string) {
  await waitFor(() => expect(trigger.hasAttribute('disabled')).toBe(false))
  fireEvent.click(trigger)
  const option = await screen.findByRole('option', { name })
  fireEvent.pointerDown(option)
  fireEvent.mouseDown(option)
  fireEvent.pointerUp(option)
  fireEvent.mouseUp(option)
  fireEvent.click(option)
}

export const NEEDS_TABLE = 'Marque ao menos uma tabela para continuar.'

/** Links by the keys and waits for "O que copiar", the date typed at the access when given. */
export async function toChoose(since = '') {
  const dialog = await openForm()
  fill('Comercial')
  if (since !== '')
    fireEvent.change(within(dialog).getByLabelText('Desde'), { target: { value: since } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Continuar' }))
  await screen.findByText(NEEDS_TABLE)
  return dialog
}

export function mark(dialog: HTMLElement, label: string) {
  fireEvent.click(within(dialog).getByRole('checkbox', { name: label }))
}

export function next(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole('button', { name: 'Continuar' }))
}
