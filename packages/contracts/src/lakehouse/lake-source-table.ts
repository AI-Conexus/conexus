import { z } from 'zod'
import { LocalizedText } from '../core/localized-text.ts'

export const LakeMode = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('CHANGED'), column: z.string(), registry: z.boolean() }),
  z.object({ kind: z.literal('WINDOW'), column: z.string() }),
  z.object({ kind: z.literal('FULL') }),
])

/**
 * What the source's dictionary says of a table now: its column count, that it has no such table, or
 * no answer.
 */
export const LakeTableDictionary = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('FOUND'),
    columns: z.int().min(0),
    /** A table of the account: the names, shown before it is marked. */
    names: z.array(z.string()).optional(),
    /** A table of the account: titled columns after an empty title, which the copy leaves out. */
    skipped: z.int().min(1).optional(),
  }),
  z.object({ kind: z.literal('MISSING') }),
  z.object({ kind: z.literal('UNANSWERED') }),
])

/**
 * What the "not found" sentence needs, so Dados never calls the live read of Tabelas. A table with
 * no `missing` was found by the last dictionary read, or came back.
 */
export const LakeTableMissing = z.discriminatedUnion('kind', [
  /** A removal list: `parent` is the label of the table it removes from; `weekly`: a Sunday whole read is on the clock. */
  z.object({ kind: z.literal('LIST'), parent: LocalizedText, weekly: z.boolean() }),
  z.object({ kind: z.literal('TABLE') }),
])
export type LakeTableMissing = z.infer<typeof LakeTableMissing>
