// The invented system's double: logins and logouts counted, tokens a test ends, reads it refuses.
import type { CredentialFake } from '@conexus/connector-sdk/testing'
import { serveOnLoopback } from '@conexus/connector-sdk/testing'
import { z } from 'zod'
import { TOKEN_ENDED } from './test-connector.ts'

const CREDENTIAL = {
  clientId: 'invented-id',
  clientSecret: 'invented-secret',
  appKey: 'invented-key',
}

const ORDERS = Array.from({ length: 137 }, (_, at) => ({
  id: at + 1,
  alterado: new Date(Date.UTC(2026, 0, 1, 0, at)).toISOString(),
}))

const ENTRIES = Array.from({ length: 25 }, (_, at) => ({ id: at + 1 }))

const ORIGIN = 'https://armazem.test'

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

export function armazemFake() {
  const switches = {
    expiresInSeconds: 300,
    endEveryToken: false,
    refuseReads: false,
    // the link pages: where the next link points, whether the second page links to itself, whether it is empty, whether it is refused
    linkOrigin: ORIGIN,
    secondLinksToItself: false,
    secondIsEmpty: false,
    refuseSecondPage: false,
  }
  // each request a link page got, as the URL came
  const pages: string[] = []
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

  /** A page of the entries after the place `marca` names (opaque to the caller, with characters a rebuilt query would change), and the link to the one that follows. */
  function entries(url: URL): Readonly<{ items: typeof ENTRIES; next: string | null }> {
    pages.push(`${url.pathname}${url.search}`)
    const marca = url.searchParams.get('marca')
    const start = marca === null ? 0 : Number(marca.replace(/^pos (\d+)\+x$/, '$1'))
    const size = Number(url.searchParams.get('limit') ?? 10)
    const second = start === size && start > 0
    const items = switches.secondIsEmpty && second ? [] : ENTRIES.slice(start, start + size)
    const after = start + items.length
    const gap = switches.secondIsEmpty && second ? start + size : after
    const point = switches.secondLinksToItself && second ? start : gap
    const more = switches.secondIsEmpty && second ? true : after < ENTRIES.length
    const next = `${switches.linkOrigin}${url.pathname}?limit=${size}&marca=${encodeURIComponent(`pos ${point}+x`)}`
    return { items, next: more ? next : null }
  }

  function read(url: URL, body: unknown): Response {
    if (url.pathname === '/lancamentos' || url.pathname === '/historico') {
      const { items, next } = entries(url)
      if (switches.refuseSecondPage && url.searchParams.has('marca'))
        return refused(403, 'NO_PERMISSION')
      if (url.pathname === '/lancamentos')
        return json({ items, ...(next === null ? {} : { proxima: next }) })
      return new Response(JSON.stringify({ items }), {
        headers: {
          'content-type': 'application/json',
          ...(next === null
            ? {}
            : { link: `<${ORIGIN}/historico?limit=1&marca=x>; rel="prev", <${next}>; rel="next"` }),
        },
      })
    }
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
    pages: () => [...pages],
    logins: () => logins,
    logouts: () => logouts,
    open: () => live.size,
    expireTokens: () => live.clear(),
  } satisfies CredentialFake & Record<string, unknown>
}

export type ArmazemFake = ReturnType<typeof armazemFake>
