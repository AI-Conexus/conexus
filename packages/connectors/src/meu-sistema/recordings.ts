// Each body the double sends, with every value invented (testing T29): recorded from the real
// service, or `writtenFrom: 'documentation'` until the real access records it.
import { readFileSync } from 'node:fs'
import { z } from 'zod'

const Recording = z.object({
  service: z.string().min(1),
  recordedAt: z.iso.date(),
  status: z.number().int(),
  body: z.record(z.string(), z.unknown()),
})

type Case = 'conta' | 'registros' | 'troca' | 'recusa-chave-errada' | 'recusa-codigo' | 'recusa-app'

export function recording(name: Case) {
  const file = new URL(`./recordings/${name}.json`, import.meta.url)
  return Recording.parse(JSON.parse(readFileSync(file, 'utf8')))
}
