import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { EvalItem } from '@conexus/contracts'
import type { Mastra } from '@mastra/core/mastra'
import { z } from 'zod'

export { Band, EvalItem, Gold, type ItemId, ItemIdSchema, Trap } from '@conexus/contracts'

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
export async function syncDataset(
  mastra: Mastra,
  file: DatasetFile,
  metadata: Record<string, unknown> = {},
): Promise<SyncResult> {
  const name = mastraDatasetName(file)
  const schemas = {
    inputSchema: EvalItem.shape.input,
    groundTruthSchema: EvalItem.shape.groundTruth,
  }
  const { datasets } = await mastra.datasets.list({ filters: { name }, perPage: false })
  const existing = datasets.find((record) => record.name === name)
  const dataset = existing
    ? await mastra.datasets.get({ id: existing.id })
    : await mastra.datasets.create({
        id: name,
        name,
        metadata: { ...metadata, version: file.version },
        ...schemas,
      })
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
