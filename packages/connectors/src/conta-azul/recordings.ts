// Gate 1 of card #2245, with no real access: each body below is shaped by the Conta Azul page in its
// `documentation`, read on 2026-12-19, with every value invented (security S40). Gate 2 records the
// real answers over these, with the account a partner releases (add.md, "The two gates"); until then
// testing T29's real recording stands open, and `shapedBy` says so on every file.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

const Recording = z.object({
  service: z.literal('Conta Azul'),
  connector: z.literal('conta-azul'),
  case: z.string().min(1),
  shapedBy: z.literal('documentation'),
  documentation: z.url().startsWith('https://developers.contaazul.com/'),
  readAt: z.iso.date(),
  route: z.object({
    method: z.enum(['GET', 'POST', 'DELETE']),
    path: z.string().startsWith('/'),
    query: z.array(z.string()),
  }),
  status: z.number().int(),
  headers: z.record(z.string(), z.string()).optional(),
  replaced: z.array(z.string()),
  body: z.unknown(),
})
type Recording = z.infer<typeof Recording>

export type Case =
  | 'troca'
  | 'renovacao'
  | 'revogacao'
  | 'conta'
  | 'recusa-app'
  | 'recusa-codigo'
  | 'recusa-renovacao'
  | 'recusa-revogada'
  | 'recusa-chave-errada'
  | 'recusa-limite'
  | 'recusa-interna'
  | 'contas-a-receber'
  | 'contas-a-pagar'
  | 'parcela'
  | 'contas-financeiras'
  | 'categorias'
  | 'centros-de-custo'
  | 'categorias-dre'
  | 'vendas'
  | 'itens-de-venda'
  | 'pessoas'
  | 'produtos'
  | 'servicos'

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

/** A recorded body as the object it is; the services' page comes inside a list of one. */
export function recordedObject(name: Case): Readonly<Record<string, unknown>> {
  const { body } = recording(name)
  const page = Array.isArray(body) && body.length === 1 ? body[0] : body
  return z.record(z.string(), z.unknown()).parse(page)
}
