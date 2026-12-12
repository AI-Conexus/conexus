import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { Mastra } from '@mastra/core/mastra'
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

export const DatasetFile = z.object({
  name: z.string().min(1),
  version: z.string().min(1),
  generator: z.object({ commit: z.string(), seed: z.number().int() }),
  items: z.array(EvalItem).min(1),
})
export type DatasetFile = z.infer<typeof DatasetFile>

/** The JSON Schema the Python generator validates its output against, so the format has one owner. */
export const DATASET_SCHEMA_FILE = new URL('../dataset.schema.json', import.meta.url)

export function datasetJsonSchema(): unknown {
  return z.toJSONSchema(DatasetFile, { target: 'draft-2020-12', io: 'input' })
}

export class DatasetItemInvalid extends Error {
  readonly code = 'DATASET_ITEM_INVALID'
  readonly path: (string | number)[]
  constructor(path: PropertyKey[], message: string) {
    const clean = path.filter((part): part is string | number => typeof part !== 'symbol')
    super(`DATASET_ITEM_INVALID ${clean.join('.')}: ${message}`)
    this.path = clean
  }
}

function refused(error: z.ZodError): never {
  const [issue] = error.issues
  throw new DatasetItemInvalid(issue?.path ?? [], issue?.message ?? 'invalid')
}

export function parseDatasetFile(raw: unknown): DatasetFile {
  const parsed = DatasetFile.safeParse(raw)
  if (!parsed.success) refused(parsed.error)
  return parsed.data
}

export async function readDatasetFile(
  path: string | URL,
): Promise<{ file: DatasetFile; digest: string }> {
  const bytes = await readFile(path)
  const digest = createHash('sha256').update(bytes).digest('hex')
  const parsed = DatasetFile.safeParse(JSON.parse(bytes.toString('utf8')))
  if (!parsed.success) refused(parsed.error)
  return { file: parsed.data, digest }
}

export type SyncResult = { datasetId: string; version: number; added: number; unchanged: number }

/** One Mastra dataset per generated version: Mastra holds an item to its first accepted payload, so a regenerated G1 is another dataset. */
export function mastraDatasetName(file: DatasetFile): string {
  return `${file.name}-${file.version}-${file.generator.commit.slice(0, 12)}`
}

/**
 * Puts the file's items into the Mastra dataset of its version, each by its `externalId`.
 * The dataset carries the item's own schemas, so Mastra refuses a bad item whoever adds it.
 * Mastra answers an item it already holds with the stored one, so syncing the same file again adds nothing.
 */
export async function syncDataset(mastra: Mastra, file: DatasetFile): Promise<SyncResult> {
  const name = mastraDatasetName(file)
  const schemas = {
    inputSchema: EvalItem.shape.input,
    groundTruthSchema: EvalItem.shape.groundTruth,
  }
  const { datasets } = await mastra.datasets.list({ filters: { name }, perPage: false })
  const existing = datasets.find((record) => record.name === name)
  const dataset = existing
    ? await mastra.datasets.get({ id: existing.id })
    : await mastra.datasets.create({ name, metadata: { version: file.version }, ...schemas })
  if (existing && !existing.groundTruthSchema) await dataset.update(schemas)
  const before = existing ? await heldIds(dataset) : new Set<string>()
  await dataset.addItems({
    items: file.items.map((entry) => ({
      externalId: entry.externalId,
      input: entry.input,
      groundTruth: entry.groundTruth,
      metadata: entry.metadata,
    })),
  })
  const unchanged = file.items.filter((entry) => before.has(entry.externalId)).length
  const { versions } = await dataset.listVersions()
  const version = Math.max(0, ...versions.map((entry) => entry.version))
  return { datasetId: dataset.id, version, added: file.items.length - unchanged, unchanged }
}

async function heldIds(dataset: Awaited<ReturnType<Mastra['datasets']['get']>>) {
  const listed = await dataset.listItems({ page: 0, perPage: 100000 })
  const rows = Array.isArray(listed) ? listed : listed.items
  return new Set(rows.flatMap((row) => (row.externalId ? [row.externalId] : [])))
}
