import type {
  DataGrantTarget,
  GrantTo,
  LakeAccess,
  LakeFolder,
  LakeLayer,
  LakeTableId,
  LakeTableName,
  TeamView,
  TreatmentModelId,
} from '@conexus/hub-api'
import { folderOf, stepsOf } from '../../../platform/lake-folders.ts'

// The web's copy of the server's rule of what a mark holds (`apps/server/src/hub/identity/lake-reach.ts`,
// `holds`), which `apps/web` may not import; reach.test.ts runs the server's own cases against it.

/** A place of the lake: a layer, a folder of it, or a table by its id and its name in the layer. */
export type Place =
  | Readonly<{ kind: 'LAYER'; layer: LakeLayer }>
  | Readonly<{ kind: 'FOLDER'; layer: LakeLayer; folder: LakeFolder }>
  | Readonly<{ kind: 'TABLE'; layer: 'bronze' | 'silver'; id: LakeTableId; name: LakeTableName }>
  | Readonly<{ kind: 'TABLE'; layer: 'gold'; id: TreatmentModelId; name: LakeTableName }>

/** Why a target reads a place, as "De onde vem" says it. */
export type Origin =
  | Readonly<{ kind: 'ROLE' }>
  | Readonly<{ kind: 'HERE' }>
  | Readonly<{ kind: 'ABOVE'; at: Place }>
  | Readonly<{ kind: 'THROUGH'; to: GrantTo; at: Place }>
  | Readonly<{ kind: 'NONE' }>

/** The lake's names by the ids the grants hold: Bronze and Prata by `LakeTableId`, Ouro by `TreatmentModelId`. */
export type LakeNames = Readonly<{
  bronze: ReadonlyMap<LakeTableId, LakeTableName>
  silver: ReadonlyMap<LakeTableId, LakeTableName>
  gold: ReadonlyMap<TreatmentModelId, LakeTableName>
}>

/** The places one target's own grants mark: a layer, its folders, its tables. A table the names miss is gone, and marks nothing on screen. */
export function marksOf(lake: LakeAccess, names: LakeNames): readonly Place[] {
  function tables(layer: 'bronze' | 'silver', ids: readonly LakeTableId[]): Place[] {
    return ids.flatMap((id) => {
      const name = names[layer].get(id)
      return name === undefined ? [] : [{ kind: 'TABLE', layer, id, name }]
    })
  }
  function models(ids: readonly TreatmentModelId[]): Place[] {
    return ids.flatMap((id) => {
      const name = names.gold.get(id)
      return name === undefined ? [] : [{ kind: 'TABLE', layer: 'gold', id, name }]
    })
  }
  function folders(layer: LakeLayer, of: readonly LakeFolder[]): Place[] {
    return of.map((folder) => ({ kind: 'FOLDER', layer, folder }))
  }
  function copied(layer: 'bronze' | 'silver'): Place[] {
    const access = lake[layer]
    switch (access.kind) {
      case 'NONE':
        return []
      case 'LAYER':
        return [{ kind: 'LAYER', layer }]
      case 'TABLES':
        return tables(layer, access.tables)
      case 'FOLDERS':
        return [...folders(layer, access.folders), ...tables(layer, access.tables)]
      default:
        return access satisfies never
    }
  }
  function gold(): Place[] {
    const access = lake.gold
    switch (access.kind) {
      case 'NONE':
        return []
      case 'LAYER':
        return [{ kind: 'LAYER', layer: 'gold' }]
      case 'MODELS':
        return models(access.models)
      case 'FOLDERS':
        return [...folders('gold', access.folders), ...models(access.models)]
      default:
        return access satisfies never
    }
  }
  return [...copied('bronze'), ...copied('silver'), ...gold()]
}

/** Whether two places are the same place. */
export function samePlace(a: Place, b: Place): boolean {
  if (a.layer !== b.layer) return false
  switch (a.kind) {
    case 'LAYER':
      return b.kind === 'LAYER'
    case 'FOLDER':
      return b.kind === 'FOLDER' && b.folder === a.folder
    case 'TABLE':
      return b.kind === 'TABLE' && b.id === a.id
    default:
      return a satisfies never
  }
}

/**
 * Whether `wider` holds `place`: a layer everything in it; a folder itself and everything whose
 * folders pass through it, which leaves a look-alike such as `vendasx` out; a table only itself.
 */
export function holds(wider: Place, place: Place): boolean {
  if (wider.layer !== place.layer) return false
  switch (wider.kind) {
    case 'LAYER':
      return true
    case 'FOLDER': {
      const inside =
        place.kind === 'FOLDER'
          ? place.folder
          : place.kind === 'TABLE'
            ? folderOf(place.name)
            : null
      return inside !== null && stepsOf(inside).includes(wider.folder)
    }
    case 'TABLE':
      return samePlace(wider, place)
    default:
      return wider satisfies never
  }
}

/** How deep a place sits: the layer 0, a folder by its levels, a table below everything. */
function depthOf(place: Place): number {
  switch (place.kind) {
    case 'LAYER':
      return 0
    case 'FOLDER':
      return stepsOf(place.folder).length
    case 'TABLE':
      return Number.POSITIVE_INFINITY
    default:
      return place satisfies never
  }
}

/** The nearest of `marks` that holds `place`, or none. */
function nearest(marks: readonly Place[], place: Place): Place | undefined {
  return marks
    .filter((mark) => holds(mark, place))
    .toSorted((a, b) => depthOf(b) - depthOf(a))
    .at(0)
}

function sameTarget(a: GrantTo, b: GrantTo): boolean {
  switch (a.kind) {
    case 'COMPANY':
      return b.kind === 'COMPANY'
    case 'TEAM':
      return b.kind === 'TEAM' && b.teamId === a.teamId
    case 'PERSON':
      return b.kind === 'PERSON' && b.personId === a.personId
    default:
      return a satisfies never
  }
}

/** Whose marks also reach `target`: a person's groups, then the whole company; a group's, the whole company. */
function widerTargets(target: GrantTo, teams: readonly TeamView[]): readonly GrantTo[] {
  const company: GrantTo = { kind: 'COMPANY' }
  switch (target.kind) {
    case 'COMPANY':
      return []
    case 'TEAM':
      return [company]
    case 'PERSON':
      return [
        ...teams
          .filter((team) => team.members.some((member) => member.personId === target.personId))
          .map((team) => ({ kind: 'TEAM' as const, teamId: team.id })),
        company,
      ]
    default:
      return target satisfies never
  }
}

/** "De onde vem" of `place` for `target`: its own mark here, then above, then through the company or its groups. */
export function originOf(
  target: GrantTo,
  place: Place,
  grants: readonly DataGrantTarget[],
  teams: readonly TeamView[],
  names: LakeNames,
): Origin {
  function marksOfTarget(to: GrantTo): readonly Place[] {
    const grant = grants.find((each) => sameTarget(each.to, to))
    return grant === undefined ? [] : marksOf(grant.lake, names)
  }
  const own = marksOfTarget(target)
  if (own.some((mark) => samePlace(mark, place))) return { kind: 'HERE' }
  const above = nearest(own, place)
  if (above !== undefined) return { kind: 'ABOVE', at: above }
  for (const to of widerTargets(target, teams)) {
    const at = nearest(marksOfTarget(to), place)
    if (at !== undefined) return { kind: 'THROUGH', to, at }
  }
  return { kind: 'NONE' }
}
