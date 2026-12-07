// The local address the person's browser talks to during the Google session: it starts a login,
// receives Google's return and takes the "I deleted it" click. The page reloads by itself.
import type { ServerResponse } from 'node:http'
import { createServer } from 'node:http'
import { z } from 'zod'

const RETURN_PATH = '/integrations/return'

type Came = Readonly<{ code: string } | { error: string }>

type Asked = {
  page: URL | null
  state: string
  note: string
  came: ((answer: Came) => void) | null
  clicked: (() => void) | null
}

function html(outgoing: ServerResponse, status: number, body: string): void {
  outgoing.writeHead(status, { 'content-type': 'text/html; charset=utf-8' })
  outgoing.end(
    `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="5"><body style="font:20px sans-serif;margin:3em">${body}</body>`,
  )
}

function redirect(outgoing: ServerResponse, status: number, location: string): void {
  outgoing.writeHead(status, { location })
  outgoing.end()
}

/** Google's return: only the login that was asked, by its state, is taken. */
function returned(asked: Asked, url: URL, outgoing: ServerResponse): void {
  const { came } = asked
  if (came === null || url.searchParams.get('state') !== asked.state) {
    html(outgoing, 400, 'This is not the login asked.')
    return
  }
  const code = url.searchParams.get('code')
  asked.came = null
  asked.note = 'Login received. Wait a few seconds.'
  redirect(outgoing, 303, '/')
  came(code === null ? { error: url.searchParams.get('error') ?? 'no code' } : { code })
}

function deleted(asked: Asked, _url: URL, outgoing: ServerResponse): void {
  const { clicked } = asked
  asked.clicked = null
  asked.note = clicked === null ? asked.note : 'Thank you. Wait a few seconds.'
  redirect(outgoing, 303, '/')
  clicked?.()
}

function google(asked: Asked, _url: URL, outgoing: ServerResponse): void {
  const open = asked.page !== null && asked.came !== null
  redirect(outgoing, open ? 302 : 303, open ? (asked.page?.href ?? '/') : '/')
}

const ROUTES = new Map([
  [RETURN_PATH, returned],
  ['/done', deleted],
  ['/google', google],
])

export async function localDoor(port: number) {
  const asked: Asked = {
    page: null,
    state: '',
    note: 'Nothing to do yet.',
    came: null,
    clicked: null,
  }
  const server = createServer((incoming, outgoing) => {
    const url = new URL(incoming.url ?? '/', 'http://localhost')
    const route = ROUTES.get(url.pathname)
    if (route === undefined) return html(outgoing, 200, asked.note)
    route(asked, url, outgoing)
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  const address = z.object({ port: z.number() }).parse(server.address())
  const origin = `http://localhost:${address.port}`
  return {
    origin,
    redirectUri: `${origin}${RETURN_PATH}`,
    tell(text: string) {
      asked.note = text
    },
    login(page: URL, state: string) {
      asked.page = page
      asked.state = state
      return new Promise<Came>((resolve) => {
        asked.came = resolve
      })
    },
    click() {
      return new Promise<void>((resolve) => {
        asked.clicked = resolve
      })
    },
    close() {
      server.close()
      server.closeAllConnections()
    },
  }
}
export type Door = Awaited<ReturnType<typeof localDoor>>
