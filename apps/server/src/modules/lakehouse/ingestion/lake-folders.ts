import type { CompanyId, LakeLayer, LakeTableName, PersonId } from '@conexus/contracts'
import {
  createLakeFolder,
  LAKE_FOLDER_MAX,
  LakeFolder,
  ListedFolder,
  listLakeFolders,
} from '@conexus/contracts'
import { eq, sql } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import type { ReadTx } from '../../../infra/database/database.ts'
import { Failure } from '../../../infra/failure.ts'
import { answer, serve } from '../../../infra/http/http.ts'
import type { IdentityPorts, LakeReach } from '../../../platform/identity/index.ts'
import { reachesFolder, reachesTable } from '../../../platform/identity/index.ts'
import { markedRowsOf } from './lake-marked.ts'
import { lakeFolder } from './schema.ts'

/** The names of the `silver` and `gold` tables, which the treatment owns, given by the Hub's start. */
export type TreatedNames = (
  tx: ReadTx,
  companyId: CompanyId,
) => Promise<Readonly<Record<Exclude<LakeLayer, 'bronze'>, readonly LakeTableName[]>>>

type Deps = Readonly<{
  identity: Pick<IdentityPorts, 'commandAs' | 'readAs' | 'mayReadLake'>
  treatedNames: TreatedNames
}>

type Viewer = Readonly<{ person: PersonId; companyId: CompanyId }>
type InLayer = Viewer & Readonly<{ layer: LakeLayer }>

/** The folders a table's or a folder's name sits in, the outermost first. */
function foldersAbove(name: string): LakeFolder[] {
  const levels = name.split('__').slice(0, -1)
  return levels.map((_, at) => LakeFolder.parse(levels.slice(0, at + 1).join('__')))
}

function folderPathOf(text: string): LakeFolder {
  const levels = text.split('__')
  const named = levels.every((level) => LakeFolder.safeParse(level).success)
  if (!named || text.length > LAKE_FOLDER_MAX) throw new Failure('LAKE_FOLDER_NAME_INVALID')
  if (levels.length > 2) throw new Failure('LAKE_FOLDER_TOO_DEEP')
  return LakeFolder.parse(text)
}

/** A layer's table names, and its folders: the ones made, and the ones those names carry. */
async function layerOf(
  deps: Pick<Deps, 'treatedNames'>,
  tx: ReadTx,
  { companyId, layer }: Pick<InLayer, 'companyId' | 'layer'>,
) {
  const names =
    layer === 'bronze'
      ? (await markedRowsOf(tx)).map((table) => table.name)
      : (await deps.treatedNames(tx, companyId))[layer]
  return { names, folders: await foldersOf(tx, layer, names) }
}

/** A layer's folders as who reads everything lists them, for a grant that names one of them. */
export function layerFoldersOf(treatedNames: TreatedNames) {
  return async (tx: ReadTx, companyId: CompanyId, layer: LakeLayer) =>
    (await layerOf({ treatedNames }, tx, { companyId, layer })).folders
}

export async function foldersOf(tx: ReadTx, layer: LakeLayer, names: readonly string[]) {
  const rows = await tx
    .select({ path: lakeFolder.path })
    .from(lakeFolder)
    .where(eq(lakeFolder.layer, layer))
  const made = rows.map((row) => LakeFolder.parse(row.path))
  return [...new Set([...made, ...[...made, ...names].flatMap(foldersAbove)])].sort()
}

/** When each folder a person made in the layer was made, where the Hub kept the time. */
export async function madeTimesOf(tx: ReadTx, layer: LakeLayer) {
  const rows = await tx
    .select({ path: lakeFolder.path, createdAt: lakeFolder.createdAt })
    .from(lakeFolder)
    .where(eq(lakeFolder.layer, layer))
  return new Map(rows.map((row) => [LakeFolder.parse(row.path), row.createdAt]))
}

/** A folder of the layer: one made, or one a table's name carries. */
export async function lakeFolderExists(
  tx: ReadTx,
  layer: LakeLayer,
  path: LakeFolder,
  names: readonly string[],
) {
  return (await foldersOf(tx, layer, names)).includes(path)
}

/**
 * The folders the reach shows: those it covers whole, and those on the way to one of them or to a
 * table it reads, each with only the tables it reads.
 */
export function seenBy(
  reach: LakeReach,
  layer: LakeLayer,
  { names, folders }: Readonly<{ names: readonly LakeTableName[]; folders: LakeFolder[] }>,
): ListedFolder[] {
  const tables = names.filter((name) => reachesTable(reach, layer, name)).sort()
  const covered = folders.filter((folder) => reachesFolder(reach, layer, folder))
  const shown = new Set<string>([...covered, ...[...covered, ...tables].flatMap(foldersAbove)])
  return folders
    .filter((folder) => shown.has(folder))
    .map((path) =>
      ListedFolder.parse({
        path,
        tables: tables.filter((name) => foldersAbove(name).at(-1) === path),
      }),
    )
}

/**
 * The folders of the lake: every member lists what their marks reach, and who manages access makes
 * one. A folder is the prefix of its tables' names, so making one writes a row only for it to exist
 * while empty; marking one is the grants' (`setLakeAccess`).
 */
export function createLakeFolders(deps: Deps) {
  function list(at: InLayer): Promise<ListedFolder[]> {
    const who = { personId: at.person, companyId: at.companyId }
    return deps.identity.readAs(who, 'readConnections', async (tx, proof) => {
      const reach = await deps.identity.mayReadLake(tx, proof)
      return seenBy(reach, at.layer, await layerOf(deps, tx, at))
    })
  }

  async function create(at: InLayer, text: string): Promise<LakeFolder> {
    const who = { personId: at.person, companyId: at.companyId }
    return deps.identity.commandAs(who, 'manageDataGrants', async (tx) => {
      const path = folderPathOf(text)
      const { folders } = await layerOf(deps, tx, at)
      if (folders.includes(path)) throw new Failure('LAKE_FOLDER_NAME_TAKEN')
      // The same folder made meanwhile meets the primary key.
      const written = await tx
        .insert(lakeFolder)
        .values({
          ...{ companyId: at.companyId, layer: at.layer, path },
          createdAt: sql`statement_timestamp()`,
        })
        .onConflictDoNothing()
        .returning({ path: lakeFolder.path })
      if (written.length === 0) throw new Failure('LAKE_FOLDER_NAME_TAKEN')
      return path
    })
  }

  function routes(app: FastifyInstance) {
    serve(app, listLakeFolders, async ({ person, params }) =>
      answer(await list({ person: person.id, ...params })),
    )
    serve(app, createLakeFolder, async ({ person, params, body, log }) => {
      const path = await create({ person: person.id, ...params }, body.path)
      log.info({ by: person.id, ...params, path }, 'LAKE_FOLDER_CREATED')
      return answer(undefined)
    })
  }

  return Object.freeze({ routes })
}
