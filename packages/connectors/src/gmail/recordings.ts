// What `scripts/record-connector.ts` saved from the real Gmail on 2026-12-19, read by the double,
// the definition's refusals and the tests (testing T29): every value of a person or a mail is
// invented, with the route and the date beside the body.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

const Recording = z.object({
  service: z.string().min(1),
  connector: z.literal('gmail'),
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

/** The cases of the session; `mensagem-anexo` and `mensagem-anexo-no-corpo` are not recorded yet. */
type Case =
  | 'conta'
  | 'troca'
  | 'renovacao'
  | 'renovacao-2'
  | 'mensagens-1'
  | 'mensagens-2'
  | 'mensagens-janela'
  | 'mensagens-vazia'
  | 'mensagem-texto'
  | 'mensagem-html'
  | 'rotulos'
  | 'perfil'
  | 'recusa-sem-ler'
  | 'recusa-id-inexistente'
  | 'recusa-cota'
  | 'recusa-chave-errada'
  | 'recusa-codigo'
  | 'recusa-segredo'
  | 'recusa-renovacao'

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

const Mail = z.looseObject({ id: z.string(), threadId: z.string(), internalDate: z.string() })

/** The two recorded mails, each as Google sent it, the double's whole mailbox. */
export function recordedMails() {
  return (['mensagem-texto', 'mensagem-html'] as const).map((name) =>
    Mail.parse(recording(name).body),
  )
}
