import { z } from 'zod'

/**
 * A column's type as the lake holds it. The owner is the kit's `TableColumnType` and
 * `DeclaredDecimal` (`packages/connector-sdk/src/tables.ts`), which @conexus/contracts does not import: the
 * same types without `json`, which the lake holds as `text`; the writer reports only what the lake
 * already accepted, so the kit's `scale <= precision` rule is not checked again here.
 */
export const LAKE_COLUMN_TYPES = [
  'text',
  'numeric',
  'bigint',
  'date',
  'timestamp',
  'boolean',
  'binary',
] as const
export const LakeColumnKind = z.object({
  type: z.enum(LAKE_COLUMN_TYPES),
  /** A `numeric` column's places as the source declared them; null when it declared none. */
  decimal: z
    .object({ precision: z.int().min(1).max(38), scale: z.int().min(0).max(38) })
    .nullable(),
})
export type LakeColumnKind = z.infer<typeof LakeColumnKind>

/** A column whose type changed in the source: the lake keeps `from` until a whole read of its table. */
export const ChangedColumn = z.object({
  name: z.string().min(1).max(60),
  from: LakeColumnKind,
  to: LakeColumnKind,
})
export type ChangedColumn = z.infer<typeof ChangedColumn>
