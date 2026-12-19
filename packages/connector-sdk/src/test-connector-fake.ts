// The invented system's double: logins and logouts counted, tokens a test ends, reads it refuses.
import type { CredentialFake } from '@conexus/connector-sdk/testing'
import { serveOnLoopback } from '@conexus/connector-sdk/testing'
import { z } from 'zod'
import { LINK_SWITCHES, linkLedger } from './test-connector-link-fake.ts'
import { TOKEN_ENDED } from './test-connector-reading.ts'

const CREDENTIAL = {
  clientId: 'invented-id',
  clientSecret: 'invented-secret',
  appKey: 'invented-key',
}

const ORDERS = Array.from({ length: 137 }, (_, at) => ({
  id: at + 1,
  alterado: new Date(Date.UTC(2026, 0, 1, 0, at)).toISOString(),
}))

const RECEIPTS = [
  { id: 'a', valor: '10.50', emitido: '2026-01-02T10:00:00.000Z' },
  { id: 'b', valor: '7.00', emitido: '2026-01-03T11:00:00.000Z' },
]

/** The lines of each receipt, read a page at a time by the receipt's key. */
const LINES: Readonly<Record<string, readonly { item: string; qtd: number }[]>> = {
  a: [
    { item: 'a1', qtd: 1 },
    { item: 'a2', qtd: 2 },
    { item: 'a3', qtd: 3 },
  ],
  b: [
    { item: 'b1', qtd: 4 },
    { item: 'b2', qtd: 5 },
  ],
}

const NOTES = {
  table: 'NOTAS',
  description: 'Notas.',
  columns: [
    { name: 'NUNOTA', type: 'bigint', description: null },
    { name: 'CODLOJA', type: 'bigint', description: null },
    { name: 'ALTERADO', type: 'timestamp', description: null },
  ],
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function refused(status: number, code: string): Response {
  return json({ code, message: 'Recusado.', details: 'Pelo dublê.' }, status)
}

/** Many receipts instead of `a` and `b`: `keys` of them, each with two lines carrying a note of `note` characters. */
export type ReceiptLines = Readonly<{ keys: number; note: number }>

/** No wide receipts: the switch starts off. */
function noLines(): ReceiptLines | null {
  return null
}

function linesOf(key: string, wide: ReceiptLines | null) {
  if (wide === null) return LINES[key] ?? []
  const nota = 'x'.repeat(wide.note)
  return [1, 2].map((at) => ({ item: `${key}-${at}`, qtd: at, nota }))
}

/** The receipts' list, by offset, of each key only; each receipt whole, and its lines by offset; or the status set for that path (`b`, `a/linhas`). */
function receiptsRead(
  url: URL,
  status: Readonly<Record<string, number>>,
  wide: ReceiptLines | null,
): Response | null {
  const offset = Number(url.searchParams.get('offset'))
  const limit = Number(url.searchParams.get('limit'))
  if (url.pathname === '/recibos') {
    const keys =
      wide === null
        ? RECEIPTS.map(({ id }) => ({ id }))
        : Array.from({ length: wide.keys }, (_, at) => ({ id: `k${at}` }))
    return json({ items: keys.slice(offset, offset + limit), total: keys.length, offset, limit })
  }
  const lines = /^\/recibos\/([a-z0-9]+)\/linhas$/.exec(url.pathname)?.[1]
  if (lines !== undefined) {
    const failing = status[`${lines}/linhas`]
    if (failing !== undefined) return refused(failing, 'RECEIPT_REFUSED')
    const held = linesOf(lines, wide)
    return json({ items: held.slice(offset, offset + limit), total: held.length, offset, limit })
  }
  const receipt = RECEIPTS.find(({ id }) => url.pathname === `/recibos/${id}`)
  if (receipt === undefined) return null
  const failing = status[receipt.id]
  return failing === undefined ? json({ recibo: receipt }) : refused(failing, 'RECEIPT_REFUSED')
}

/** What a test flips about the receipts: a key whose read answers a status instead of the receipt, and the lines it holds. */
function receiptSwitches() {
  return { receiptStatus: {} as Record<string, number>, receiptLines: noLines() }
}

export function armazemFake() {
  const switches = {
    expiresInSeconds: 300,
    endEveryToken: false,
    refuseReads: false,
    ...receiptSwitches(),
    ...LINK_SWITCHES,
  }
  const ledger = linkLedger(switches)
  const live = new Set<string>()
  let logins = 0
  let logouts = 0

  function login(form: URLSearchParams, appKey: string | null): Response {
    const sent = [form.get('client_id'), form.get('client_secret'), appKey]
    if (sent.join() !== Object.values(CREDENTIAL).join()) return refused(401, 'BAD_KEY')
    logins += 1
    const token = `token-${logins}`
    live.add(token)
    return json({ access_token: token, expires_in: switches.expiresInSeconds })
  }

  function read(url: URL, body: unknown): Response {
    const linked = ledger.read(url)
    if (linked !== null) return linked
    if (url.pathname === '/lojas')
      return json({ items: [{ id: 1 }], total: 1, offset: 0, limit: 1 })
    if (url.pathname === '/pedidos') {
      const offset = Number(url.searchParams.get('offset'))
      const limit = Number(url.searchParams.get('limit'))
      const since = url.searchParams.get('since') ?? ''
      const held = ORDERS.filter((order) => order.alterado >= since)
      return json({
        items: held.slice(offset, offset + limit),
        total: held.length,
        offset,
        limit,
      })
    }
    const receipts = receiptsRead(url, switches.receiptStatus, switches.receiptLines)
    if (receipts !== null) return receipts
    if (url.pathname === '/dicionario') {
      const { tables: asked } = z.object({ tables: z.array(z.string()) }).parse(body)
      return json({ tables: [NOTES].filter(({ table }) => asked.includes(table)) })
    }
    return refused(404, 'NO_ROUTE')
  }

  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/token')
      return login(new URLSearchParams(await request.text()), request.headers.get('x-app-key'))
    const token = request.headers.get('authorization')?.replace('Bearer ', '') ?? ''
    if (switches.endEveryToken || !live.has(token)) return refused(403, TOKEN_ENDED)
    if (url.pathname === '/logout') {
      logouts += 1
      live.delete(token)
      return json({ ended: true })
    }
    if (switches.refuseReads) return refused(403, 'NO_PERMISSION')
    const text = await request.text()
    if (url.pathname === '/pedidos' && request.method === 'POST') return json({ id: 1 })
    return read(url, text === '' ? undefined : JSON.parse(text))
  }

  return {
    credential: CREDENTIAL,
    handle,
    serve: () => serveOnLoopback(handle),
    switches,
    pages: ledger.pages,
    logins: () => logins,
    logouts: () => logouts,
    open: () => live.size,
    expireTokens: () => live.clear(),
  } satisfies CredentialFake & Record<string, unknown>
}

export type ArmazemFake = ReturnType<typeof armazemFake>
