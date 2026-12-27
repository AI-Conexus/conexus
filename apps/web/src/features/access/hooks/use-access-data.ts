import type {
  CompanyId,
  Connection,
  ConnectionAccess,
  ConnectionId,
  ConnectorEntry,
  GrantTo,
  LakeAccess,
  LakeFolder,
  LakeLayer,
  LakeTableId,
  LakeTableName,
  LakeTableSummary,
  ListedFolder,
  Member,
  OperationId,
  PersonId,
  TeamView,
  TreatedTable,
  TreatmentModelId,
} from '@conexus/contracts'
import { OperationId as OperationIdSchema } from '@conexus/contracts'
import { useSuspenseQuery } from '@tanstack/react-query'
import { HubFailure } from '../../../platform/hub.ts'
import { i18n, textOf } from '../../../platform/i18n.ts'
import { folderOf, levelName, stepsOf } from '../../../platform/lake-folders.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { everyMemberQuery } from '../../identity/api/queries.ts'
import { teamsQuery } from '../../identity/api/team-queries.ts'
import {
  copiedTablesQuery,
  dataGrantsQuery,
  lakeFoldersQuery,
  treatedTablesQuery,
} from '../api/queries.ts'
import type { LakeNames, Place } from '../utils/reach.ts'
import { samePlace } from '../utils/reach.ts'

export type Target = Readonly<{
  key: string
  to: GrantTo
  label: string
  /** An owner or an administrator, who reads the whole lake by the role and takes no mark. */
  byRole?: true
}>
type Tool = Readonly<{ id: OperationId; label: string }>
type Subject = Readonly<{ id: string; label: string; tools: readonly Tool[] }>
export type System = Readonly<{ id: ConnectionId; name: string; subjects: readonly Subject[] }>
/** A table to mark: its id in the grants, its name in the layer, and its label. */
export type Choice<Id> = Readonly<{ id: Id; name: LakeTableName; label: string }>
export type Lake = Readonly<{
  bronze: readonly Choice<LakeTableId>[]
  silver: readonly Choice<LakeTableId>[]
  gold: readonly Choice<TreatmentModelId>[]
}>
type Folders = Readonly<Record<LakeLayer, readonly ListedFolder[]>>

export const NO_LAKE: LakeAccess = {
  bronze: { kind: 'NONE' },
  silver: { kind: 'NONE' },
  gold: { kind: 'NONE' },
}
export const NO_CONNECTION: ConnectionAccess = { kind: 'NONE' }
/** A place a person opened that is not there now: what they read is the refusal of a write for that. */
export const PLACE_GONE = new HubFailure('WRITE_STALE', { outcomeUnknown: false })

export function keyOf(to: GrantTo): string {
  switch (to.kind) {
    case 'COMPANY':
      return 'COMPANY'
    case 'TEAM':
      return `TEAM:${to.teamId}`
    case 'PERSON':
      return `PERSON:${to.personId}`
    default:
      return to satisfies never
  }
}

/** The tables of one layer directly in `folder` (null: the layer's top). */
export function tablesIn<Id>(
  tables: readonly Choice<Id>[],
  folder: LakeFolder | null,
): readonly Choice<Id>[] {
  return tables.filter((table) => folderOf(table.name) === folder)
}

function targetsOf(
  teams: readonly TeamView[],
  members: readonly { personId: PersonId; name: string; role: Member['role'] }[],
): Target[] {
  return [
    ...teams.map((team) => ({
      key: `TEAM:${team.id}`,
      to: { kind: 'TEAM' as const, teamId: team.id },
      label: team.name,
    })),
    { key: 'COMPANY', to: { kind: 'COMPANY' as const }, label: i18n.t('access:wholeCompany') },
    ...members.map((member) => ({
      key: `PERSON:${member.personId}`,
      to: { kind: 'PERSON' as const, personId: member.personId },
      label: member.name,
      ...((member.role === 'owner' || member.role === 'admin') && { byRole: true as const }),
    })),
  ]
}

function systemsOf(
  connections: readonly Connection[],
  connectors: readonly ConnectorEntry[],
): System[] {
  return connections.map((connection) => {
    const subjects = connectors.find((each) => each.id === connection.connector)?.subjects ?? []
    return {
      id: connection.id,
      name: connection.name,
      subjects: subjects.flatMap((subject) => {
        const tools = subject.operations.flatMap((operation) => {
          const id = OperationIdSchema.safeParse(operation.id)
          return id.success ? [{ id: id.data, label: textOf(operation.label) }] : []
        })
        return tools.length === 0 ? [] : [{ id: subject.id, label: textOf(subject.label), tools }]
      }),
    }
  })
}

function lakeOf(copied: readonly LakeTableSummary[], treated: readonly TreatedTable[]): Lake {
  return {
    bronze: copied.map((table) => ({ id: table.id, name: table.name, label: textOf(table.label) })),
    // A Prata table is granted by the copy it treats, whose id its entry carries whatever its name.
    silver: treated.flatMap((table) =>
      table.layer === 'silver'
        ? [{ id: table.id, name: table.name, label: textOf(table.label) }]
        : [],
    ),
    gold: treated.flatMap((table) =>
      table.layer === 'gold' ? [{ id: table.id, name: table.name, label: table.name }] : [],
    ),
  }
}

function tablePlaces(lake: Lake, layer: LakeLayer, of: LakeFolder | null | 'ANY') {
  function within<Id>(tables: readonly Choice<Id>[]) {
    return of === 'ANY' ? tables : tablesIn(tables, of)
  }
  if (layer === 'gold')
    return within(lake.gold).map(({ id, name }) => ({ kind: 'TABLE' as const, layer, id, name }))
  return within(lake[layer]).map(({ id, name }) => ({ kind: 'TABLE' as const, layer, id, name }))
}

/** The places of the lake and their names on screen. */
function placesOf(
  lake: Lake,
  folders: Folders,
  folderName: (layer: LakeLayer, folder: LakeFolder) => string,
) {
  /** The tables of a layer directly in `folder` (null: the layer's top), as places. */
  function placesIn(layer: LakeLayer, folder: LakeFolder | null): readonly Place[] {
    return tablePlaces(lake, layer, folder)
  }
  /** The table of this name in the layer, as a place keyed by the id its layer's grants use. */
  function tableNamed(layer: LakeLayer, name: LakeTableName): Place | undefined {
    return placesIn(layer, folderOf(name)).find(
      (place) => place.kind === 'TABLE' && place.name === name,
    )
  }
  /** A table's label: a Bronze or Prata table's kit label, an Ouro model's name. */
  function tableLabel(place: Extract<Place, { kind: 'TABLE' }>): string {
    return lake[place.layer].find((table) => table.id === place.id)?.label ?? place.name
  }
  function stepNames(layer: LakeLayer, folder: LakeFolder | null): string[] {
    return folder === null ? [] : stepsOf(folder).map((step) => folderName(layer, step))
  }
  /** "Prata › vendas › norte", or the same path ending in a table's label. */
  function placeName(place: Place): string {
    switch (place.kind) {
      case 'LAYER':
        return layerName(place.layer)
      case 'FOLDER':
        return [layerName(place.layer), ...stepNames(place.layer, place.folder)].join(' › ')
      case 'TABLE': {
        const steps = stepNames(place.layer, folderOf(place.name))
        return [layerName(place.layer), ...steps, tableLabel(place)].join(' › ')
      }
      default:
        return place satisfies never
    }
  }
  /** Whether a place a person opened still is that one: its folder listed, its table under the same name. */
  function stands(place: Place): boolean {
    switch (place.kind) {
      case 'LAYER':
        return true
      case 'FOLDER':
        return folders[place.layer].some(({ path }) => path === place.folder)
      case 'TABLE': {
        const now = tableNamed(place.layer, place.name)
        return now !== undefined && samePlace(now, place)
      }
      default:
        return place satisfies never
    }
  }
  /** Where to look for a place that no longer stands: the same table under its new name, else its layer. */
  function standingFor(place: Place): Place {
    const { layer } = place
    const table =
      place.kind === 'TABLE'
        ? tablePlaces(lake, layer, 'ANY').find((one) => one.id === place.id)
        : undefined
    return table ?? { kind: 'LAYER', layer }
  }
  return { folderName, tableLabel, placeName, placesIn, tableNamed, stands, standingFor }
}

/** What the Hub lists, named for a person: the targets, the systems and their tools, and the lake by layer and folder. */
export function useAccessData(companyId: CompanyId) {
  const { teams } = useSuspenseQuery(teamsQuery(companyId)).data
  const members = useSuspenseQuery(everyMemberQuery(companyId)).data
  const { connections, connectors } = useSuspenseQuery(connectionsQuery(companyId)).data
  const copied = useSuspenseQuery(copiedTablesQuery(companyId)).data
  const treated = useSuspenseQuery(treatedTablesQuery(companyId)).data
  const { targets: granted, apps } = useSuspenseQuery(dataGrantsQuery(companyId)).data
  const folders: Folders = {
    bronze: useSuspenseQuery(lakeFoldersQuery(companyId, 'bronze')).data,
    silver: useSuspenseQuery(lakeFoldersQuery(companyId, 'silver')).data,
    gold: useSuspenseQuery(lakeFoldersQuery(companyId, 'gold')).data,
  }
  const lake = lakeOf(copied, treated.tables)
  const names: LakeNames = {
    bronze: new Map(lake.bronze.map((table) => [table.id, table.name])),
    silver: new Map(lake.silver.map((table) => [table.id, table.name])),
    gold: new Map(lake.gold.map((table) => [table.id, table.name])),
  }
  /** A folder's name on screen: a Bronze source's is its connector's (E6 A), any other its last level. */
  function folderName(layer: LakeLayer, folder: LakeFolder): string {
    if (layer !== 'bronze' || folderOf(folder) !== null) return levelName(folder)
    const source = copied.find((table) => folderOf(table.name) === folder)?.connection.connector
    return connectors.find((one) => one.id === source)?.name ?? levelName(folder)
  }
  return {
    ...{ targets: targetsOf(teams, members), teams, systems: systemsOf(connections, connectors) },
    ...{ lake, names, folders, granted, apps },
    grantOf: new Map(granted.map((target) => [keyOf(target.to), target])),
    ...placesOf(lake, folders, folderName),
  }
}

export type AccessData = ReturnType<typeof useAccessData>
