// Each body the double sends, with every value invented (testing T29). Its `writtenFrom` says
// `documentation` until the real access records it, then `service`.
import { readFileSync } from 'node:fs'
import { z } from 'zod'

const Recording = z.object({
  service: z.string().min(1),
  recordedAt: z.iso.date(),
  status: z.number().int(),
  body: z.record(z.string(), z.unknown()),
})

type Case =
  | 'conta'
  | 'troca'
  | 'renovacao'
  | 'planilhas'
  | 'abas-precos'
  | 'abas-clientes'
  | 'grade-precos'
  | 'grade-clientes'
  | 'grade-antigos'
  | 'recusa-chave-errada'
  | 'recusa-sem-escopo'
  | 'recusa-api-desligada'
  | 'recusa-arquivo'
  | 'recusa-codigo'
  | 'recusa-app'

export function recording(name: Case) {
  const file = new URL(`./recordings/${name}.json`, import.meta.url)
  return Recording.parse(JSON.parse(readFileSync(file, 'utf8')))
}
