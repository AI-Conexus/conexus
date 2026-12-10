import { z } from 'zod'
import { APP_LIMITS } from './limits.ts'

// The manifest of a version, contract 1 (decision 0055): the shipping list the Hub reads when it
// receives a version, its entry, its static files and its migrations (code C26).

const MAX_PATH = 512

/** A relative path of the version's folder: no empty, `.` or `..` segment, never absolute. */
export const FilePath = z
  .string()
  .max(MAX_PATH)
  .regex(/^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/)
  .refine((path) => !path.split('/').some((segment) => segment === '.' || segment === '..'))

/** A role of the app, as `defineRoles` names it. */
export const RoleName = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/)

export const LAKE_TABLE_NAME_MAX = 60
/** A folder's or a table's own name: single `_` between words, none at an edge. */
const SEGMENT = '[a-z][a-z0-9]*(?:_[a-z0-9]+)*'
/** How a table is named in a company's lake: up to two folders and the table, joined by `__`. */
export const LAKE_TABLE_NAME_PATTERN = new RegExp(
  `^(?=.{1,${LAKE_TABLE_NAME_MAX}}$)${SEGMENT}(?:__${SEGMENT}){0,2}$`,
)

/** The name the app reads a lake table by: no `__`, which the platform keeps for its own. */
export const DataAlias = z
  .string()
  .regex(/^[a-z](?:_?[a-z0-9])*$/)
  .max(48)
export type DataAlias = z.infer<typeof DataAlias>

const Column = z.string().min(1).max(63)

const Dataset = z.strictObject({
  alias: DataAlias,
  table: z.string().regex(LAKE_TABLE_NAME_PATTERN),
  columns: z.array(Column).min(1).max(200),
  window: z.strictObject({ column: Column, months: z.int().min(1).max(120) }).optional(),
})
export type Dataset = z.infer<typeof Dataset>

const Migration = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/),
  // One statement per item, so a migration is applied whole in one transaction (0043, check 11).
  statements: z.array(z.string().trim().min(1)).min(1),
})

function unique(values: readonly string[]): boolean {
  return new Set(values).size === values.length
}

export const Manifest = z
  .strictObject({
    contract: z.literal(1),
    entry: FilePath.refine((path) => path.endsWith('.js')),
    // The shapes of the operations, which the manifests before decision 0055's amendment held:
    // accepted so they stay valid (0019), never read. The app's Worker checks every call with the
    // app's own Zod (`serveApp`).
    operations: z.record(z.string(), z.unknown()).optional(),
    // The roles the app declares, with what a person reads in Quem usa o app; a manifest before
    // them stays valid (0019).
    roles: z
      .array(z.strictObject({ name: RoleName, label: z.string().trim().min(1).max(40) }))
      .max(20)
      .refine((list) => unique(list.map(({ name }) => name)))
      .optional(),
    // The connectors' reads the app calls (step 20), by the kit's ids, for the Hub to check them;
    // a manifest before them stays valid (0019).
    connectors: z
      .array(
        z.strictObject({
          connector: z.string().regex(/^[a-z][a-z0-9-]{1,31}$/),
          operations: z
            .array(z.string().regex(/^[a-z][a-zA-Z0-9]{1,39}$/))
            .min(1)
            .max(100),
        }),
      )
      .max(20)
      .refine((list) => unique(list.map(({ connector }) => connector)))
      .optional(),
    // The lake tables the app reads, which the Hub checks at each send and publish; a manifest
    // before them stays valid (0019).
    data: z
      .array(Dataset)
      .max(50)
      .refine((list) => unique(list.map(({ alias }) => alias)))
      .optional(),
    migrations: z.array(Migration).refine((list) => unique(list.map(({ id }) => id))),
    assets: z
      .array(FilePath)
      .max(APP_LIMITS.files)
      .refine((paths) => unique(paths)),
  })
  .refine((manifest) => !manifest.assets.includes(manifest.entry))
export type Manifest = z.infer<typeof Manifest>

/** Where the static files sit in a version's folder, beside the manifest and the entry module. */
export const ASSETS_FOLDER = 'assets'

/** Every file a version's folder must hold besides `manifest.json`, by its path in the folder. */
export function versionFiles(manifest: Manifest): string[] {
  return [manifest.entry, ...manifest.assets.map((path) => `${ASSETS_FOLDER}/${path}`)]
}
