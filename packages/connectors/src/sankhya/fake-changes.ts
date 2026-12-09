// The double's test routes that change the row an id names, which no real Sankhya has.
import { z } from 'zod'
import type { CopyTables } from './fake-tables.ts'

const STAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/

const Derivation = z.object({
  nunota: z.int().min(1),
  dtalter: z.string().regex(STAMP),
  quantidade: z.number().positive().optional(),
})

const RowChange = z.object({
  acao: z.enum(['ALTERAR', 'CRIAR', 'APAGAR']),
  dtalter: z.string().regex(STAMP).optional(),
  vlrvenda: z.string().optional(),
})

/** A note also leaves by the deletion lists, or is only written to them. */
const NoteChange = RowChange.extend({
  acao: z.enum(['ALTERAR', 'CRIAR', 'APAGAR', 'EXCLUIR', 'LISTAR']),
})

/** The routes that change the row an id names: whether it did. */
export const ROW_CHANGES = new Map<
  string,
  (tables: CopyTables, id: number, request: Request) => Promise<boolean>
>([
  [
    'notas',
    async (tables, nunota, request) => {
      const { acao, dtalter } = NoteChange.parse(await request.json())
      return tables.note(nunota, acao, dtalter)
    },
  ],
  [
    'precos',
    async (tables, codprod, request) => {
      const { acao, vlrvenda } = RowChange.parse(await request.json())
      return tables.price(codprod, acao, vlrvenda)
    },
  ],
  ['nfe', async (tables, nunota) => tables.nfe(nunota)],
  [
    'faturar',
    async (tables, origin, request) => {
      const { nunota, dtalter, quantidade } = Derivation.parse(await request.json())
      const quantity = quantidade === undefined ? {} : { quantity: quantidade }
      return tables.derive(origin, { nunota, at: dtalter, ...quantity })
    },
  ],
])
