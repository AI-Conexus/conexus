import { rename, writeFile } from 'node:fs/promises'
import { z } from 'zod'
import type { DatasetFile, EvalItem, Gold } from './dataset.ts'
import { ItemIdSchema } from './dataset.ts'
import type { LakePort } from './lake.ts'
import { sameValue } from './quantity.ts'

export const GoldMismatch = z.object({
  externalId: ItemIdSchema,
  expected: z.unknown(),
  got: z.unknown(),
})
export type GoldMismatch = { externalId: EvalItem['externalId']; expected: Gold; got: unknown }

/** The fact "this digest was checked on this lake": the owner is this file, the round only reads it. */
export const GoldCheckReceipt = z.object({
  datasetDigest: z.string().regex(/^[0-9a-f]{64}$/),
  lake: z.string().min(1),
  checkedAt: z.iso.datetime(),
  items: z.number().int().nonnegative(),
  mismatches: z.array(GoldMismatch),
})
export type GoldCheckReceipt = z.infer<typeof GoldCheckReceipt>

export class GoldCheckFailed extends Error {
  readonly code: 'GOLD_MISMATCH_ON_LAKE' | 'LAKE_NOT_READY' | 'DEADLINE_REPEATED' | 'READ_REFUSED'
  readonly externalId: string | null
  constructor(code: GoldCheckFailed['code'], externalId: string | null) {
    super(`${code}${externalId ? ` ${externalId}` : ''}`)
    this.code = code
    this.externalId = externalId
  }
}

type Cells = (string | null)[][]

/** Whether the lake's first cell or column says what the generator knows is right. */
export function sameAnswer(gold: Gold, rows: Cells): boolean {
  const first = rows[0]?.[0] ?? null
  switch (gold.kind) {
    case 'count':
      return first !== null && Number(first) === gold.value
    case 'value': {
      if (first === null) return false
      return sameValue(Number(first), gold.value, gold.tolerance)
    }
    case 'month':
      return first?.startsWith(gold.value) === true
    case 'list': {
      const got = rows.map((row) => row[0] ?? '')
      if (gold.ordered)
        return got.length === gold.items.length && got.every((cell, i) => cell === gold.items[i])
      return (
        got.length === gold.items.length &&
        [...got].sort().join('\n') === [...gold.items].sort().join('\n')
      )
    }
    case 'refusal':
    case 'clarify':
      return true
    // An analysis has one reference SQL per number (`referenceReads`): an item-level SQL never matches it.
    case 'analysis':
      return false
  }
}

const DEADLINE_LIMIT = 3
const BUSY_LIMIT = 5

async function readRows(
  lake: LakePort,
  item: EvalItem,
  sql: string,
  wait: (ms: number) => Promise<void>,
) {
  let deadlines = 0
  for (let busy = 0; ; ) {
    const answer = await lake.read({ kind: 'QUERY', sql })
    if (answer.kind === 'ROWS') return answer.rows
    if (answer.kind === 'LAKE_NOT_READY') throw new GoldCheckFailed('LAKE_NOT_READY', null)
    if (answer.kind === 'BUSY' && busy++ < BUSY_LIMIT) {
      await wait(answer.waitMs ?? 2000)
      continue
    }
    if (answer.kind === 'DEADLINE' && ++deadlines < DEADLINE_LIMIT) continue
    if (answer.kind === 'DEADLINE') throw new GoldCheckFailed('DEADLINE_REPEATED', item.externalId)
    throw new GoldCheckFailed('READ_REFUSED', item.externalId)
  }
}

/** One SQL an item is checked by, and whether its rows say what the gold says. */
type ReferenceRead = { sql: string; matches: (rows: Cells) => boolean }

function referenceReads(item: EvalItem): ReferenceRead[] {
  const { gold, referenceSql } = item.groundTruth
  const whole =
    referenceSql === null
      ? []
      : [{ sql: referenceSql, matches: (rows: Cells) => sameAnswer(gold, rows) }]
  if (gold.kind !== 'analysis') return whole
  const numbers = gold.numbers.map(({ anyOf, referenceSql: sql }) => ({
    sql,
    // One row, one column per form, in the order of the forms.
    matches: (rows: Cells) =>
      rows.length === 1 &&
      rows[0]?.length === anyOf.length &&
      anyOf.every((form, i) => {
        const cell = rows[0]?.[i] ?? null
        return cell !== null && sameValue(Number(cell), form.value, form.tolerance)
      }),
  }))
  return [...whole, ...numbers]
}

/**
 * Runs each item's reference SQL on the lake through the Hub and compares it with the answer the generator computed.
 * An item with no SQL (a refusal or a question to ask back) has nothing to read and is not counted.
 */
export async function checkGoldOnLake(
  file: DatasetFile,
  digest: string,
  lake: LakePort,
  options: {
    lakeName: string
    now?: () => Date
    wait?: (ms: number) => Promise<void>
    paceMs?: number
  },
): Promise<GoldCheckReceipt> {
  const wait = options.wait ?? ((ms) => new Promise<void>((done) => setTimeout(done, ms)))
  const mismatches: GoldMismatch[] = []
  let items = 0
  let read = 0
  for (const item of file.items) {
    const reads = referenceReads(item)
    if (reads.length === 0 || item.metadata.lake !== options.lakeName) continue
    items += 1
    for (const { sql, matches } of reads) {
      if (read > 0 && options.paceMs) await wait(options.paceMs)
      read += 1
      const rows = await readRows(lake, item, sql, wait)
      if (!matches(rows)) {
        mismatches.push({
          externalId: item.externalId,
          expected: item.groundTruth.gold,
          got: rows.slice(0, 5),
        })
      }
    }
  }
  return {
    datasetDigest: digest,
    lake: options.lakeName,
    checkedAt: (options.now ?? (() => new Date()))().toISOString(),
    items,
    mismatches,
  }
}

/** The receipt is written only when nothing differs, and by rename, so a half file never stands for a check. */
export async function writeReceipt(path: string, receipt: GoldCheckReceipt): Promise<void> {
  const first = receipt.mismatches[0]
  if (first) throw new GoldCheckFailed('GOLD_MISMATCH_ON_LAKE', first.externalId)
  const temp = `${path}.tmp`
  await writeFile(temp, `${JSON.stringify(receipt, null, 2)}\n`)
  await rename(temp, path)
}
