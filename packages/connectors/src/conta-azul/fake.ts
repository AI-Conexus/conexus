// Conta Azul on this machine: its login page, its tokens, its revocation and its reads, answering
// with the bodies of `recordings/`, which its documentation shapes (gate 1 of card #2245).
import type { Held, OAuthFake } from '@conexus/connector-sdk/testing'
import {
  authorizePage,
  exchangeCode,
  nextKey,
  serveOnLoopback,
  tokenRoute,
} from '@conexus/connector-sdk/testing'
import { z } from 'zod'
import type { Case } from './recordings.ts'
import { recordedObject, recording } from './recordings.ts'

const APP = { clientId: 'conta-azul-app-inventado', clientSecret: 'conta-azul-segredo-inventado' }
const REDIRECT_URI = 'https://hub.exemplo.test/integrations/return'
const Rows = z.array(z.record(z.string(), z.unknown()))

/** Each list route: the recording it pages, where its rows and total sit. */
const LISTS: Readonly<Record<string, Readonly<{ name: Case; rows: string; total: string }>>> = {
  '/v1/financeiro/contas-a-receber': {
    name: 'contas-a-receber',
    rows: 'itens',
    total: 'itens_totais',
  },
  '/v1/financeiro/contas-a-pagar': { name: 'contas-a-pagar', rows: 'itens', total: 'itens_totais' },
  '/v1/financeiro/contas-financeiras': {
    name: 'contas-financeiras',
    rows: 'itens',
    total: 'itens_totais',
  },
  '/v1/financeiro/categorias': { name: 'categorias', rows: 'itens', total: 'itens_totais' },
  '/v1/financeiro/centros-de-custo': {
    name: 'centros-de-custo',
    rows: 'itens',
    total: 'itens_totais',
  },
  '/v1/venda/busca': { name: 'vendas', rows: 'itens', total: 'total_itens' },
  '/v1/pessoas': { name: 'pessoas', rows: 'items', total: 'totalItems' },
  '/v1/produtos': { name: 'produtos', rows: 'items', total: 'totalItems' },
}

/** "É obrigatório informar ao menos um intervalo de datas completo" (`obterReceitasPorFiltro`). */
const SPANNED = new Set(['/v1/financeiro/contas-a-receber', '/v1/financeiro/contas-a-pagar'])

type Switches = {
  /** Every renewal answers `access_revoked`, as after the company took the access away. */
  revoked: boolean
  /** The next read answers 429 with `Retry-After`, once. */
  busyOnce: boolean
}

export type ContaAzulFake = OAuthFake &
  Readonly<{
    switches: Switches
    /** The access keys issued so far end (401 `invalid_token`); a renewal gives a good one. */
    expireAccess: () => void
    /** Each read's path and query, in order. */
    asked: () => readonly string[]
    /** The accounts whose connection was revoked. */
    revokedAccounts: () => readonly string[]
  }>

type World = {
  app: typeof APP
  redirectUri: string
  pkce: 'NONE'
  clientAuth: 'BASIC'
  codes: Map<string, Held<object>>
  count: { issued: number }
  access: Set<string>
  refresh: Set<string>
  switches: Switches
  asked: string[]
  revokedAccounts: string[]
}

/** The login as the connector declares it: no PKCE, the app's keys in `Authorization: Basic`. */
function worldOf(redirectUri: string): World {
  return {
    app: APP,
    redirectUri,
    pkce: 'NONE',
    clientAuth: 'BASIC',
    codes: new Map(),
    count: { issued: 0 },
    access: new Set(),
    refresh: new Set(),
    switches: { revoked: false, busyOnce: false },
    asked: [],
    revokedAccounts: [],
  }
}

function recorded(name: Case, changed: object = {}): Response {
  const { body, status, headers } = recording(name)
  if (body === null) return new Response(null, { status, headers })
  const object = typeof body === 'object' && !Array.isArray(body) ? { ...body, ...changed } : body
  return Response.json(object, { status, headers })
}

/** A new pair of keys; the renewal key is good once, as Conta Azul's is (`renewingaccesstoken`). */
function issue(world: World, name: 'troca' | 'renovacao'): Response {
  const access = nextKey(world, 'ak')
  const refresh = nextKey(world, 'rk')
  world.access.add(access)
  world.refresh.add(refresh)
  return recorded(name, { access_token: access, refresh_token: refresh })
}

function token(world: World, request: Request): Promise<Response> {
  return tokenRoute(world, request, () => recorded('recusa-app'), {
    exchange: (_world, form) =>
      exchangeCode(world, form, {
        invalid: () => recorded('recusa-codigo'),
        issue: () => issue(world, 'troca'),
      }),
    renew: async (_world, form) => {
      if (world.switches.revoked) return recorded('recusa-revogada')
      return world.refresh.delete(form.get('refresh_token') ?? '')
        ? issue(world, 'renovacao')
        : recorded('recusa-renovacao')
    },
  })
}

/** A route error in the body the routes send: `{ error }` with a message (`commonmistakes`). */
function routeError(status: number, message: string): Response {
  return Response.json({ error: message }, { status })
}

/** One page by its number and size, out of the recorded rows, the total counting them all. */
function page(url: URL, list: Readonly<{ name: Case; rows: string; total: string }>): Response {
  const body = recordedObject(list.name)
  const rows = Rows.parse(body[list.rows])
  const number = Number(url.searchParams.get('pagina') ?? 1)
  const size = Number(url.searchParams.get('tamanho_pagina') ?? 10)
  const start = (number - 1) * size
  return Response.json({
    ...body,
    [list.rows]: rows.slice(start, start + size),
    [list.total]: rows.length,
  })
}

function spanned(url: URL): boolean {
  const q = url.searchParams
  return ['vencimento', 'alteracao'].some(
    (span) => q.has(`data_${span}_de`) && q.has(`data_${span}_ate`),
  )
}

/** The record one id names among the rows of a list, or none. */
function among(name: Case, rows: string, id: string): boolean {
  return Rows.parse(recordedObject(name)[rows]).some((row) => row.id === id)
}

function detail(path: string): Response | null {
  const installment = /^\/v1\/financeiro\/parcelas\/([^/]+)$/.exec(path)
  if (installment !== null) {
    const id = decodeURIComponent(installment[1] ?? '')
    return among('contas-a-receber', 'itens', id) || among('contas-a-pagar', 'itens', id)
      ? recorded('parcela', { id })
      : routeError(404, 'Parcela não encontrada.')
  }
  const items = /^\/v1\/venda\/([^/]+)\/itens$/.exec(path)
  if (items !== null)
    return among('vendas', 'itens', decodeURIComponent(items[1] ?? ''))
      ? recorded('itens-de-venda')
      : routeError(404, 'Venda não encontrada.')
  return null
}

function read(world: World, url: URL): Response {
  world.asked.push(`${url.pathname}${url.search}`)
  if (world.switches.busyOnce) {
    world.switches.busyOnce = false
    return recorded('recusa-limite')
  }
  if (url.pathname === '/v1/pessoas/conta-conectada') return recorded('conta')
  if (url.pathname === '/v1/financeiro/categorias-dre') return recorded('categorias-dre')
  if (url.pathname === '/v1/servicos') return recorded('servicos')
  const list = LISTS[url.pathname]
  if (list !== undefined) {
    if (SPANNED.has(url.pathname) && !spanned(url))
      return routeError(400, 'É obrigatório informar ao menos um intervalo de datas completo.')
    return page(url, list)
  }
  return detail(url.pathname) ?? routeError(404, 'Rota não encontrada.')
}

async function handle(world: World, request: Request): Promise<Response> {
  const url = new URL(request.url)
  if (url.pathname === '/oauth/authorize' && request.method === 'GET')
    return authorizePage(world, url, {
      prefix: 'cd',
      invalid: () => routeError(400, 'Pedido de autorização inválido.'),
      refuses: () => false,
      extra: () => ({}),
    })
  if (url.pathname === '/oauth/token' && request.method === 'POST') return token(world, request)
  const key = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? ''
  if (!world.access.has(key)) return recorded('recusa-chave-errada')
  const revoked = /^\/oauth\/connections\/([^/]+)$/.exec(url.pathname)
  if (revoked !== null && request.method === 'DELETE') {
    world.revokedAccounts.push(decodeURIComponent(revoked[1] ?? ''))
    world.refresh.clear()
    return recorded('revogacao')
  }
  return read(world, url)
}

/** Conta Azul on one origin for its login page, its tokens and its API, taking the Hub's `redirectUri`. */
export function contaAzulFake({ redirectUri = REDIRECT_URI } = {}): ContaAzulFake {
  const world = worldOf(redirectUri)
  return {
    app: APP,
    redirectUri,
    handle: (request) => handle(world, request),
    serve: () => serveOnLoopback((request) => handle(world, request)),
    switches: world.switches,
    expireAccess: () => world.access.clear(),
    asked: () => [...world.asked],
    revokedAccounts: () => [...world.revokedAccounts],
  }
}
