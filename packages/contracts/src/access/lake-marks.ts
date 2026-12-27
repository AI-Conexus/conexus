import type { LakeTableId } from '../lakehouse/lake-copies.ts'
import type { LakeFolder } from '../lakehouse/lake-folders.ts'
import type { TreatmentModelId } from '../lakehouse/treatment.ts'
import type { LakeAccess, LakePlace, ModelLayerAccess, TableLayerAccess } from './data-grants.ts'

// The one editor of a target's lake from a place: "Dar acesso" adds a place, "Tirar" removes the
// target's own mark. Both layers of copied tables and the layer of models share one shape here. The
// screen builds its change with it, and the Hub refuses a change on a place that is not one of its
// two results.

type Marks<Id> =
  | { kind: 'NONE' }
  | { kind: 'LAYER' }
  | { kind: 'IDS'; ids: Id[] }
  | { kind: 'FOLDERS'; folders: LakeFolder[]; ids: Id[] }

type Spot<Id> = { kind: 'LAYER' } | { kind: 'FOLDER'; folder: LakeFolder } | { kind: 'ID'; id: Id }

function add<Id>(marks: Marks<Id>, spot: Spot<Id>): Marks<Id> {
  if (spot.kind === 'LAYER' || marks.kind === 'LAYER') return { kind: 'LAYER' }
  const folders = marks.kind === 'FOLDERS' ? marks.folders : []
  const ids = marks.kind === 'NONE' ? [] : marks.ids
  if (spot.kind === 'FOLDER') {
    const more = folders.includes(spot.folder) ? folders : [...folders, spot.folder]
    return { kind: 'FOLDERS', folders: more, ids }
  }
  const more = ids.includes(spot.id) ? ids : [...ids, spot.id]
  return folders.length > 0 ? { kind: 'FOLDERS', folders, ids: more } : { kind: 'IDS', ids: more }
}

function remove<Id>(marks: Marks<Id>, spot: Spot<Id>): Marks<Id> {
  if (spot.kind === 'LAYER') return marks.kind === 'LAYER' ? { kind: 'NONE' } : marks
  if (marks.kind === 'NONE' || marks.kind === 'LAYER') return marks
  const before = marks.kind === 'FOLDERS' ? marks.folders : []
  const folders = spot.kind === 'FOLDER' ? before.filter((one) => one !== spot.folder) : before
  const ids = spot.kind === 'ID' ? marks.ids.filter((one) => one !== spot.id) : marks.ids
  if (folders.length > 0) return { kind: 'FOLDERS', folders, ids }
  return ids.length > 0 ? { kind: 'IDS', ids } : { kind: 'NONE' }
}

function tableMarks(access: TableLayerAccess): Marks<LakeTableId> {
  switch (access.kind) {
    case 'NONE':
    case 'LAYER':
      return { kind: access.kind }
    case 'TABLES':
      return { kind: 'IDS', ids: access.tables }
    case 'FOLDERS':
      return { kind: 'FOLDERS', folders: access.folders, ids: access.tables }
    default:
      return access satisfies never
  }
}

function tableAccess(marks: Marks<LakeTableId>): TableLayerAccess {
  switch (marks.kind) {
    case 'NONE':
    case 'LAYER':
      return { kind: marks.kind }
    case 'IDS':
      return { kind: 'TABLES', tables: marks.ids }
    case 'FOLDERS':
      return { kind: 'FOLDERS', folders: marks.folders, tables: marks.ids }
    default:
      return marks satisfies never
  }
}

function modelMarks(access: ModelLayerAccess): Marks<TreatmentModelId> {
  switch (access.kind) {
    case 'NONE':
    case 'LAYER':
      return { kind: access.kind }
    case 'MODELS':
      return { kind: 'IDS', ids: access.models }
    case 'FOLDERS':
      return { kind: 'FOLDERS', folders: access.folders, ids: access.models }
    default:
      return access satisfies never
  }
}

function modelAccess(marks: Marks<TreatmentModelId>): ModelLayerAccess {
  switch (marks.kind) {
    case 'NONE':
    case 'LAYER':
      return { kind: marks.kind }
    case 'IDS':
      return { kind: 'MODELS', models: marks.ids }
    case 'FOLDERS':
      return { kind: 'FOLDERS', folders: marks.folders, models: marks.ids }
    default:
      return marks satisfies never
  }
}

type Edit = <Id>(marks: Marks<Id>, spot: Spot<Id>) => Marks<Id>

function edited(lake: LakeAccess, place: LakePlace, edit: Edit): LakeAccess {
  switch (place.layer) {
    case 'gold': {
      const spot: Spot<TreatmentModelId> =
        place.kind === 'TABLE' ? { kind: 'ID', id: place.id } : place
      return { ...lake, gold: modelAccess(edit(modelMarks(lake.gold), spot)) }
    }
    case 'bronze':
    case 'silver': {
      const { layer } = place
      const spot: Spot<LakeTableId> = place.kind === 'TABLE' ? { kind: 'ID', id: place.id } : place
      return { ...lake, [layer]: tableAccess(edit(tableMarks(lake[layer]), spot)) }
    }
    default:
      return place satisfies never
  }
}

/**
 * One target's lake with `place` marked: a layer becomes `LAYER`; a folder joins `FOLDERS`, keeping the
 * tables or models marked; a table joins `TABLES` / `MODELS`, or the `tables` / `models` of `FOLDERS`.
 */
export function withMark(lake: LakeAccess, place: LakePlace): LakeAccess {
  return edited(lake, place, add)
}

/**
 * One target's lake without its own mark on `place`: a `LAYER` becomes `NONE`; `FOLDERS` left with no
 * folder becomes `TABLES` / `MODELS`, or `NONE` when nothing is left; an empty `TABLES` / `MODELS` becomes `NONE`.
 */
export function withoutMark(lake: LakeAccess, place: LakePlace): LakeAccess {
  return edited(lake, place, remove)
}
