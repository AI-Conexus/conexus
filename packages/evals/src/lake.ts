import type { CompanyId, LakeReadRequest } from '@conexus/contracts'
import { Described, ReadAnswer } from '@conexus/contracts'
import type { z } from 'zod'

export type QueryRead = Extract<z.infer<typeof LakeReadRequest>, { kind: 'QUERY' }>

/** What the régua asks of a company's lake: the same two calls the Hub gives an agent's person. */
export type LakePort = {
  describe(): Promise<Described>
  read(request: QueryRead): Promise<ReadAnswer>
}

export class LakeAnswerInvalid extends Error {
  readonly code = 'LAKE_ANSWER_INVALID'
  readonly route: string
  constructor(route: string) {
    super(`LAKE_ANSWER_INVALID ${route}`)
    this.route = route
  }
}

export class HubRefused extends Error {
  readonly code = 'HUB_REFUSED'
  readonly route: string
  readonly status: number
  constructor(route: string, status: number) {
    super(`HUB_REFUSED ${route} status=${status}`)
    this.route = route
    this.status = status
  }
}

/** The route waits up to 30 s for a query; the call gives up a little after. */
const DEADLINE_MS = 40_000

export type Send = (url: string, init?: RequestInit) => Promise<Response>

/**
 * The lake of a company on a Hub, read by the Hub's own routes with a signed-in person's cookie.
 * Every answer passes its schema before anything trusts it (code C27).
 */
export function hubLake(args: {
  origin: string
  companyId: CompanyId
  cookie: string
  send: Send
}): LakePort {
  const { send } = args
  const base = `${args.origin}/api/companies/${args.companyId}/data`
  const headers = { cookie: args.cookie, origin: args.origin }
  return {
    async describe() {
      const response = await send(`${base}/catalog`, {
        headers,
        signal: AbortSignal.timeout(DEADLINE_MS),
      })
      if (response.status !== 200) throw new HubRefused('catalog', response.status)
      const parsed = Described.safeParse(await response.json())
      if (!parsed.success) throw new LakeAnswerInvalid('catalog')
      return parsed.data
    },
    async read(request) {
      const response = await send(`${base}/read`, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(DEADLINE_MS),
      })
      if (response.status !== 200) throw new HubRefused('read', response.status)
      const parsed = ReadAnswer.safeParse(await response.json())
      if (!parsed.success) throw new LakeAnswerInvalid('read')
      return parsed.data
    },
  }
}
