import type { LakeLayer, LakeTableName, ListedFolder } from '@conexus/hub-api'
import { LakeFolder } from '@conexus/hub-api'

// What a lake name says about folders, which every subject that shows one reads here (web W4).

/** What separates the levels of a lake name: `vendas__norte__metas`. */
const LEVEL = '__'

/** The folder a table's or a folder's name sits in, or null at the layer's top: `vendas__norte__metas` gives `vendas__norte`. */
export function folderOf(name: string): LakeFolder | null {
  const end = name.lastIndexOf(LEVEL)
  return end === -1 ? null : LakeFolder.parse(name.slice(0, end))
}

/** The folders directly inside `at` (null: the layer's top), sorted by name. */
export function foldersIn(
  listed: readonly ListedFolder[],
  at: LakeFolder | null,
): readonly ListedFolder[] {
  return listed
    .filter((folder) => folderOf(folder.path) === at)
    .toSorted((a, b) => a.path.localeCompare(b.path))
}

/** The tables a folder holds at any depth, for its count. */
export function tableCount(listed: readonly ListedFolder[], folder: LakeFolder): number {
  return listed
    .filter(({ path }) => path === folder || path.startsWith(`${folder}${LEVEL}`))
    .reduce((sum, { tables }) => sum + tables.length, 0)
}

/** The folders above and including `folder`, the outermost first, for the path. */
export function stepsOf(folder: LakeFolder): readonly LakeFolder[] {
  const above = folderOf(folder)
  return above === null ? [folder] : [...stepsOf(above), folder]
}

/** The last level of a folder's or a table's name, which is its name on screen (E6 A). A Bronze folder's is the connector's, read by the caller from the folder's tables. */
export function levelName(name: LakeFolder | LakeTableName): string {
  const above = folderOf(name)
  return above === null ? name : name.slice(above.length + LEVEL.length)
}

/** The name of `level` inside `folder` (null: the layer's top): the one writer of the join. */
export function nameIn(folder: string | null, level: string): string {
  return folder === null ? level : `${folder}${LEVEL}${level}`
}

/** Whether `name` is one level, with no folder of its own inside it. */
export function isOneLevel(name: string): boolean {
  return !name.includes(LEVEL)
}

/** A table's whole SQL name, `silver.vendas__pedidos`: the one writer of that text. */
export function sqlNameOf(layer: LakeLayer, name: string): string {
  return `${layer}.${name}`
}

/**
 * The folders whose marks start and stop reaching a table moved from `from` to `to` (null: the layer's top),
 * the server's rule that a folder holds each name under `<folder>__` (`apps/server/src/hub/identity/lake-reach.ts:28-41`).
 */
export function moveReach(
  from: LakeFolder | null,
  to: LakeFolder | null,
): Readonly<{ gains: readonly LakeFolder[]; loses: readonly LakeFolder[] }> {
  const before = from === null ? [] : stepsOf(from)
  const after = to === null ? [] : stepsOf(to)
  return {
    gains: after.filter((folder) => !before.includes(folder)),
    loses: before.filter((folder) => !after.includes(folder)),
  }
}
