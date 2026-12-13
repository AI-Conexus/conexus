// What the Google session (`record-google-agenda.ts`) sends and keeps. The app's keys and every
// token stay in the process: a raw file holds `REDACTED` where a token came (security S40).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AppKeys, Connector, ProviderRequest } from '@conexus/connectors'
import { z } from 'zod'
import { bodyOf } from '../apps/server/src/hub/connectors/wire.ts'

export const REDACTED = 'REDACTED'
export const MINUTE_MS = 60_000

const GoogleKeys = z.object({
  web: z.object({
    client_id: z.string().min(1),
    client_secret: z.string().min(1),
    redirect_uris: z.array(z.string()).default([]),
  }),
})

/** The app's keys from the file Google offers for download. No message ever quotes the file. */
export function keysOf(text: string, redirectUri: string): AppKeys {
  let parsed: ReturnType<typeof GoogleKeys.safeParse>
  try {
    parsed = GoogleKeys.safeParse(JSON.parse(text))
  } catch {
    // The parser's own message quotes the text, which holds the secret.
    throw new Error('The keys file is not JSON.')
  }
  if (!parsed.success)
    throw new Error('The keys file is not the "Web application" JSON that Google offers.')
  const { client_id, client_secret, redirect_uris } = parsed.data.web
  if (!redirect_uris.includes(redirectUri))
    throw new Error(`The keys file does not list the redirect address ${redirectUri}.`)
  return { clientId: client_id, clientSecret: client_secret }
}

/** What a raw file keeps: the route as sent (no key), the status and the body, tokens redacted. */
export const AgendaRaw = z.object({
  case: z.string().min(1),
  method: z.string(),
  path: z.string(),
  query: z.record(z.string(), z.string()),
  status: z.number().int(),
  body: z.unknown(),
  recordedAt: z.iso.date(),
})
export type AgendaRaw = z.infer<typeof AgendaRaw>

export type Session = Readonly<{
  fetch: typeof fetch
  connector: Connector
  app: AppKeys
  out: string
  port: number
  say: (line: string) => void
  wait: (ms: number) => Promise<void>
  now: () => Date
}>

export type Sent = Readonly<{ status: number; body: unknown }>

/** Sends one request and keeps nothing: the body as it arrived, parsed when it is JSON. */
export async function sent(s: Session, request: Request): Promise<Sent> {
  const response = await s.fetch(request, { signal: AbortSignal.timeout(MINUTE_MS) })
  const bytes = await bodyOf(response)
  if (bytes === null) throw new Error(`The answer (status ${response.status}) is too large.`)
  const text = Buffer.from(bytes).toString('utf8')
  try {
    return { status: response.status, body: z.unknown().parse(JSON.parse(text)) }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    return { status: response.status, body: text }
  }
}

/** The raw folder of one session. A file never holds a key this process saw. */
export class Kept {
  private readonly secrets: Set<string>
  private readonly s: Session

  constructor(s: Session) {
    this.s = s
    this.secrets = new Set([s.app.clientSecret])
    mkdirSync(s.out, { recursive: true })
  }

  hide(secret: string): void {
    this.secrets.add(secret)
  }

  write(name: string, value: unknown): void {
    const text = JSON.stringify(value, null, 2)
    for (const secret of this.secrets)
      if (text.includes(secret)) throw new Error(`${name} would hold a key; nothing is saved.`)
    writeFileSync(join(this.s.out, name), `${text}\n`, { mode: 0o600 })
  }

  save(name: string, request: ProviderRequest, answer: Sent): void {
    const raw: AgendaRaw = {
      case: name,
      method: request.method,
      path: request.path,
      query: request.query,
      status: answer.status,
      body: answer.body,
      recordedAt: this.s.now().toISOString().slice(0, 10),
    }
    this.write(`${name}.raw.json`, raw)
    this.s.say(`  ${name}: status ${answer.status}`)
  }
}

/** The token answer with its keys taken out, for the raw file. */
export function redactedTokens(body: unknown): unknown {
  const fields = z.record(z.string(), z.unknown()).safeParse(body)
  if (!fields.success) return body
  return Object.fromEntries(
    Object.entries(fields.data).map(([name, value]) => [
      name,
      ['access_token', 'refresh_token', 'id_token'].includes(name) ? REDACTED : value,
    ]),
  )
}

/** The raw files of one session, in order. A measure's own file (`medida-*`) is never a recording. */
export function rawsIn(folder: string): AgendaRaw[] {
  return readdirSync(folder)
    .filter((name) => name.endsWith('.raw.json') && !name.startsWith('medida-'))
    .sort()
    .map((name) => AgendaRaw.parse(JSON.parse(readFileSync(join(folder, name), 'utf8'))))
}
