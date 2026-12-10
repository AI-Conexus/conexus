import type { LakeFolder, LakeLayer, LakeTableName } from '@conexus/hub-api'

/** What one mark on the lake covers: a whole layer, a folder of it, or one table. */
export type LakeContainer =
  | Readonly<{ kind: 'LAYER'; layer: LakeLayer }>
  | Readonly<{ kind: 'FOLDER'; layer: LakeLayer; folder: LakeFolder }>
  | Readonly<{ kind: 'TABLE'; layer: LakeLayer; name: LakeTableName }>

/** What of the lake a person reads: all of it, for an owner or an administrator, or some containers. */
export type LakeReach =
  | Readonly<{ kind: 'ALL' }>
  | Readonly<{ kind: 'SOME'; containers: readonly LakeContainer[] }>

function pathOf(container: LakeContainer): string {
  switch (container.kind) {
    case 'LAYER':
      return ''
    case 'FOLDER':
      return container.folder
    case 'TABLE':
      return container.name
    default:
      return container satisfies never
  }
}

/**
 * Whether `container` holds the path of its layer: a layer every one; a folder each under
 * `<folder>__`, which leaves a look-alike such as `vendasx__` out; a table only itself.
 */
function holds(container: LakeContainer, layer: LakeLayer, path: string): boolean {
  if (container.layer !== layer) return false
  switch (container.kind) {
    case 'LAYER':
      return true
    case 'FOLDER':
      return path.startsWith(`${container.folder}__`)
    case 'TABLE':
      return path === container.name
    default:
      return container satisfies never
  }
}

/** A table covers nothing but itself, and a container is not wider than itself. */
function covers(wider: LakeContainer, each: LakeContainer): boolean {
  return wider !== each && wider.kind !== 'TABLE' && holds(wider, each.layer, pathOf(each))
}

function keyOf(container: LakeContainer): string {
  return `${container.layer}/${container.kind}/${pathOf(container)}`
}

/** The reach of these containers: each once, none a wider one covers, sorted so equal reaches are equal. */
export function lakeReachOf(containers: readonly LakeContainer[]): LakeReach {
  const unique = [...new Map(containers.map((each) => [keyOf(each), each])).values()]
  const kept = unique.filter((each) => !unique.some((wider) => covers(wider, each)))
  return {
    kind: 'SOME',
    containers: kept.toSorted((a, b) => keyOf(a).localeCompare(keyOf(b))),
  }
}

/** Whether the reach covers the table of this name in this layer. */
export function reachesTable(reach: LakeReach, layer: LakeLayer, name: LakeTableName): boolean {
  return reach.kind === 'ALL' || reach.containers.some((each) => holds(each, layer, name))
}
