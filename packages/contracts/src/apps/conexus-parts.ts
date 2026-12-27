import { z } from 'zod'
import { AppVersionFailure } from './apps.ts'

/** Why the version did not reach the app: the send's failure, or another send holding the Projeto. */
export const PreviewFailure = z.enum([...AppVersionFailure.options, 'APP_VERSION_SENDING'])
export type PreviewFailure = z.infer<typeof PreviewFailure>

const Name = z.string().min(1).max(63)

/** What names the node a migration was refused for; the server cuts to its bound. */
export const MigrationSubject = z.string().max(60)

/**
 * Why a migration or the app's lake data did not enter: the names the database, the fixed list or
 * the manifest gave, never a value (code C52, security S40).
 */
export const MigrationCause = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('database'),
    sqlstate: z.string().regex(/^[0-9A-Z]{5}$/),
    table: Name.optional(),
    column: Name.optional(),
    constraint: Name.optional(),
  }),
  z.object({ kind: z.literal('data'), table: Name, column: Name.optional() }),
  z.object({
    kind: z.literal('rule'),
    migration: z.string(),
    statement: z.int().positive(),
    subject: MigrationSubject,
  }),
])
export type MigrationCause = z.infer<typeof MigrationCause>

/**
 * Whether the turn's version reached the Projeto's app (step 14.1), by its number: `sending` from
 * the moment it is saved, kept in its message until the send says `ready` or `failed`.
 */
export const PreviewData = z.discriminatedUnion('state', [
  z.object({ state: z.literal('sending'), number: z.int().positive() }),
  z.object({ state: z.literal('ready'), number: z.int().positive() }),
  z.object({
    state: z.literal('failed'),
    number: z.int().positive(),
    code: PreviewFailure,
    cause: MigrationCause.optional(),
  }),
])
export type PreviewData = z.infer<typeof PreviewData>
