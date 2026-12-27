// The calls of one person to the Hub, with their own cookies. Step 1819.
import { ATTEMPT_KEY_HEADER } from '@conexus/contracts'
import type { APIRequestContext } from 'playwright-core'
import { z } from 'zod'

type Sent = {
  params?: Record<string, string>
  query?: Record<string, string>
  data?: unknown
  key?: string
}

function fill(path: string, params: Record<string, string> = {}): string {
  return path.replace(/\{(\w+)\}/g, (_, name: string) => params[name] ?? '')
}

/** One person's calls, with their own cookies; a refusal says the route as the contract writes it, the status and the code. */
export function personAt(email: string, client: APIRequestContext) {
  async function call(method: string, path: string, sent: Sent = {}) {
    const query = sent.query ? `?${new URLSearchParams(sent.query)}` : ''
    const answer = await client.fetch(fill(path, sent.params) + query, {
      method,
      data: sent.data,
      headers: sent.key ? { [ATTEMPT_KEY_HEADER]: sent.key } : undefined,
    })
    const isJson = answer.headers()['content-type']?.includes('json')
    const body: unknown = isJson ? z.unknown().parse(await answer.json()) : undefined
    const code = z.object({ code: z.string() }).safeParse(body)
    const refused = `${method} ${path}: ${answer.status()}${code.success ? ` ${code.data.code}` : ''}`
    return { status: answer.status(), body, refused }
  }
  /** The body of a call the Hub accepted; a refusal stops the command. */
  async function ask(method: string, path: string, sent?: Sent) {
    const answer = await call(method, path, sent)
    if (answer.status >= 400) throw new Error(answer.refused)
    return answer.body
  }
  /** Whether the Hub let the person in: a wrong login is an answer, a refusal of the route is not. */
  async function enter(secret: string) {
    const answer = await call('POST', '/api/auth/sign-in/email', {
      data: { email, password: secret },
    })
    if (answer.status === 401) return false
    if (answer.status >= 400) throw new Error(answer.refused)
    return true
  }
  return {
    email,
    ask,
    enter,
    dispose: () => client.dispose(),
  }
}
export type Caller = ReturnType<typeof personAt>
