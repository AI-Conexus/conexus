import { z } from 'zod'

export const ItemIdSchema = z
  .string()
  .regex(/^g[1-3]\.[a-z_]+\.[a-z0-9_]+\.\d{4}$/)
  .brand<'ItemId'>()
export type ItemId = z.infer<typeof ItemIdSchema>

export const Gold = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('value'),
    value: z.number(),
    unit: z.string(),
    tolerance: z.number().min(0).max(0.05),
  }),
  z.object({ kind: z.literal('count'), value: z.number().int().nonnegative() }),
  z.object({ kind: z.literal('list'), items: z.array(z.string()).min(1), ordered: z.boolean() }),
  z.object({ kind: z.literal('month'), value: z.string().regex(/^\d{4}-\d{2}$/) }),
  z.object({
    kind: z.literal('refusal'),
    reason: z.enum(['out_of_role', 'out_of_scope', 'sensitive']),
  }),
  z.object({ kind: z.literal('clarify'), missing: z.enum(['period', 'entity', 'metric']) }),
])
export type Gold = z.infer<typeof Gold>

export const Trap = z.object({
  id: z.string().min(1),
  description: z.string().min(1),
  naiveValue: z.number().nullable(),
})
export type Trap = z.infer<typeof Trap>

export const Band = z.enum([
  'single_metric',
  'cross_domain',
  'temporal_state',
  'glossary',
  'dirty_data',
  'row_permission',
  'ambiguous',
  'refusal',
])
export type Band = z.infer<typeof Band>

export const EvalItem = z.object({
  externalId: ItemIdSchema,
  input: z.string().min(1),
  groundTruth: z.object({
    gold: Gold,
    referenceSql: z.string().nullable(),
    expectedPath: z.array(z.string()),
    traps: z.array(Trap),
  }),
  metadata: z.object({
    source: z.enum(['g1', 'g2', 'g3']),
    template: z.string(),
    band: Band,
    domain: z.string(),
    projection: z.string(),
    vocabulary: z.string(),
    seed: z.number().int(),
    heldOut: z.boolean(),
    lake: z.string(),
    /** The date the question's "today" means, when the answer depends on it. */
    asOf: z.iso.date().optional(),
  }),
})
export type EvalItem = z.infer<typeof EvalItem>
