// What `scripts/record-connector.ts` saved from the real service on 2026-12-07, read by the double,
// the definition's refusals and the tests (testing T29): every value of a person or an event is
// invented, with the route and the date beside the body.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

const Recording = z.object({
  service: z.string().min(1),
  connector: z.literal('google-agenda'),
  case: z.string().min(1),
  route: z.object({
    method: z.enum(['GET', 'POST']),
    path: z.string().startsWith('/'),
    query: z.array(z.string()),
  }),
  recordedAt: z.iso.date(),
  status: z.number().int(),
  replaced: z.array(z.string()),
  body: z.record(z.string(), z.unknown()),
})
type Recording = z.infer<typeof Recording>

type Case =
  | 'conta'
  | `eventos-completa-${1 | 2 | 3 | 4}`
  | 'eventos-apagado'
  | 'eventos-livre-particular'
  | 'eventos-vazia'
  | 'troca'
  | 'troca-sem-agenda'
  | 'renovacao'
  | 'recusa-chave-errada'
  | 'recusa-codigo'
  | 'recusa-instante-antigo'
  | 'recusa-renovacao'
  | 'recusa-segredo'
  | 'recusa-sem-escopo'

const kept = new Map<Case, Recording>()

export function recording(name: Case): Recording {
  const found = kept.get(name)
  if (found !== undefined) return found
  const read = Recording.parse(
    JSON.parse(readFileSync(join(import.meta.dirname, 'recordings', `${name}.json`), 'utf8')),
  )
  kept.set(name, read)
  return read
}

const Page = z.object({ items: z.array(z.looseObject({ id: z.string(), updated: z.string() })) })

/** The calendar as the whole list read it, page after page: every event, the cancelled ones too. */
export function recordedEvents() {
  return ([1, 2, 3, 4] as const).flatMap(
    (page) => Page.parse(recording(`eventos-completa-${page}`).body).items,
  )
}
