import type {
  CompanyId,
  LakeAccess,
  LakeFolder,
  LakeLayer,
  LakeTableId,
  ListedFolder,
  TreatmentModelId,
} from '@conexus/contracts'
import { setLakeAccess } from '@conexus/contracts'
import type { TFunction } from 'i18next'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SeenNotice } from '../../../components/changed-notice.tsx'
import { SectionTitle } from '../../../components/list.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { useNotice } from '../../../components/ui/notice.tsx'
import { ChoiceSelect } from '../../../components/ui/select.tsx'
import type { EditVariables } from '../../../platform/hub.ts'
import { foldersIn } from '../../../platform/lake-folders.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { shownOnScreen, useEdit } from '../../../platform/use-edit.ts'
import { sendLakeAccess } from '../api/queries.ts'
import type { AccessData, Choice, Target } from '../hooks/use-access-data.ts'
import { keyOf, tablesIn } from '../hooks/use-access-data.ts'
import type { Place } from '../utils/reach.ts'
import { holds, originOf, samePlace } from '../utils/reach.ts'
import { Box, toggled } from './choices.tsx'
import { LeftDraft } from './left-draft.tsx'

type LayerKind = 'NONE' | 'LAYER' | 'SOME'

/** What one layer's tree marks: the folders, and the tables or models outside them. */
type Marked<Id> = Readonly<{ folders: readonly LakeFolder[]; ids: readonly Id[] }>

/** The tree of one layer for one target: a folder marked marks what is inside, and what the company or a group gives shows as given. */
function MarkTree<Id extends LakeTableId | TreatmentModelId>(props: {
  layer: LakeLayer
  data: AccessData
  target: Target
  listed: readonly ListedFolder[]
  tables: readonly Choice<Id>[]
  marked: Marked<Id>
  onMarked: (marked: Marked<Id>) => void
  placeOf: (table: Choice<Id>) => Place
}) {
  const { t } = useTranslation('access')
  const { layer, data, target, marked } = props
  const others = data.granted.filter((grant) => keyOf(grant.to) !== target.key)
  function folderPlace(folder: LakeFolder): Place {
    return { kind: 'FOLDER', layer, folder }
  }
  const chosen = [
    ...marked.folders.map(folderPlace),
    ...props.tables.filter((table) => marked.ids.includes(table.id)).map(props.placeOf),
  ]
  /** Why `place` reads without its own box: a folder marked above it, or the company or a group. */
  function given(place: Place): string | undefined {
    const above = chosen.find(
      (mark) => mark.kind === 'FOLDER' && holds(mark, place) && !samePlace(mark, place),
    )
    if (above?.kind === 'FOLDER')
      return t('byFolder', { folder: data.folderName(layer, above.folder) })
    const origin = originOf(target.to, place, others, data.teams, data.names)
    if (origin.kind !== 'THROUGH') return undefined
    if (origin.to.kind !== 'TEAM') return t('byCompany')
    const { teamId } = origin.to
    return t('byTeam', { team: data.teams.find((team) => team.id === teamId)?.name })
  }
  function Branch({ at }: { at: LakeFolder | null }): ReactNode {
    return (
      <>
        {foldersIn(props.listed, at).map(({ path }) => {
          const place = folderPlace(path)
          const note = given(place)
          const own = marked.folders.includes(path)
          const inside = chosen.some((mark) => holds(place, mark) && !samePlace(place, mark))
          return (
            <li key={path} className="flex flex-col">
              <Box
                label={data.folderName(layer, path)}
                checked={own || note !== undefined}
                disabled={note !== undefined}
                note={note}
                partial={!own && note === undefined && inside}
                onChange={(on) =>
                  props.onMarked({
                    ...marked,
                    folders: on
                      ? [...marked.folders, path]
                      : marked.folders.filter((one) => one !== path),
                  })
                }
              />
              <ul className="flex flex-col pl-lg">
                <Branch at={path} />
              </ul>
            </li>
          )
        })}
        {tablesIn(props.tables, at).map((table) => {
          const note = given(props.placeOf(table))
          return (
            <li key={table.id}>
              <Box
                label={table.label}
                checked={marked.ids.includes(table.id) || note !== undefined}
                disabled={note !== undefined}
                note={note}
                onChange={(on) =>
                  props.onMarked({ ...marked, ids: toggled(marked.ids, table.id, on) })
                }
              />
            </li>
          )
        })}
      </>
    )
  }
  return (
    <ul aria-label={layerName(layer)} className="flex flex-col">
      <Branch at={null} />
    </ul>
  )
}

/** One layer's choice: nothing, the whole layer, or what is marked in its tree. */
type LayerState<Id> = Readonly<{ kind: LayerKind; marked: Marked<Id> }>

function layerChoices(t: TFunction<'access'>) {
  return [
    { value: 'NONE', label: t('level.none') },
    { value: 'LAYER', label: t('level.layer') },
    { value: 'SOME', label: t('level.tables') },
  ]
}

function layerChoiceOf(value: string | null): LayerKind {
  return value === 'LAYER' || value === 'SOME' ? value : 'NONE'
}

function stateOf(access: LakeAccess['bronze']): LayerState<LakeTableId> {
  const kind = access.kind === 'NONE' || access.kind === 'LAYER' ? access.kind : 'SOME'
  const folders = access.kind === 'FOLDERS' ? access.folders : []
  const ids = access.kind === 'TABLES' || access.kind === 'FOLDERS' ? access.tables : []
  return { kind, marked: { folders, ids } }
}

function goldStateOf(access: LakeAccess['gold']): LayerState<TreatmentModelId> {
  const kind = access.kind === 'NONE' || access.kind === 'LAYER' ? access.kind : 'SOME'
  const folders = access.kind === 'FOLDERS' ? access.folders : []
  const ids = access.kind === 'MODELS' || access.kind === 'FOLDERS' ? access.models : []
  return { kind, marked: { folders, ids } }
}

function LayerChoice<Id extends LakeTableId | TreatmentModelId>(props: {
  layer: LakeLayer
  data: AccessData
  target: Target
  tables: readonly Choice<Id>[]
  placeOf: (table: Choice<Id>) => Place
  value: LayerState<Id>
  onValue: (value: LayerState<Id>) => void
}) {
  const { t } = useTranslation('access')
  const { layer, value } = props
  const label = layerName(layer)
  // The marks the person had when they chose nothing or the whole layer, to show again on return.
  const [unmarked, setUnmarked] = useState<Marked<Id>>({ folders: [], ids: [] })
  function choose(kind: LayerKind) {
    if (value.kind === 'SOME') setUnmarked(value.marked)
    props.onValue({ kind, marked: value.kind === 'SOME' ? value.marked : unmarked })
  }
  return (
    <div className="flex flex-col gap-sm">
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <span>{label}</span>
        <ChoiceSelect
          label={t('accessToLayer', { layer: label })}
          value={value.kind}
          items={layerChoices(t)}
          onValueChange={(kind) => choose(layerChoiceOf(kind))}
          className="w-full md:w-64"
        />
      </div>
      {value.kind === 'SOME' && (
        <MarkTree
          layer={layer}
          data={props.data}
          target={props.target}
          listed={props.data.folders[layer]}
          tables={props.tables}
          placeOf={props.placeOf}
          marked={value.marked}
          onMarked={(marked) => props.onValue({ ...value, marked })}
        />
      )}
    </div>
  )
}

/** The marks to send: a folder inside another marked folder, and a table a marked folder holds, go with it. */
function sentOf<Id>(
  layer: LakeLayer,
  { kind, marked }: LayerState<Id>,
  placeOf: (id: Id) => Place | undefined,
): LayerState<Id> {
  const folders = marked.folders.map((folder): Place => ({ kind: 'FOLDER', layer, folder }))
  function inside(place: Place) {
    return folders.some((wider) => holds(wider, place) && !samePlace(wider, place))
  }
  return {
    kind,
    marked: {
      folders: marked.folders.filter((folder) => !inside({ kind: 'FOLDER', layer, folder })),
      ids: marked.ids.filter((id) => {
        const place = placeOf(id)
        return place === undefined || !inside(place)
      }),
    },
  }
}

function tablesOf({ kind, marked }: LayerState<LakeTableId>): LakeAccess['bronze'] {
  if (kind !== 'SOME') return { kind }
  return marked.folders.length > 0
    ? { kind: 'FOLDERS', folders: [...marked.folders], tables: [...marked.ids] }
    : { kind: 'TABLES', tables: [...marked.ids] }
}

function modelsOf({ kind, marked }: LayerState<TreatmentModelId>): LakeAccess['gold'] {
  if (kind !== 'SOME') return { kind }
  return marked.folders.length > 0
    ? { kind: 'FOLDERS', folders: [...marked.folders], models: [...marked.ids] }
    : { kind: 'MODELS', models: [...marked.ids] }
}

function isEmpty({ kind, marked }: LayerState<unknown>): boolean {
  return kind === 'SOME' && marked.folders.length + marked.ids.length === 0
}

function copiedPlace(layer: 'bronze' | 'silver') {
  return (table: Choice<LakeTableId>): Place => ({ kind: 'TABLE', layer, ...table })
}

function modelPlace(table: Choice<TreatmentModelId>): Place {
  return { kind: 'TABLE', layer: 'gold', ...table }
}

function byId<Id>(tables: readonly Choice<Id>[], placeOf: (table: Choice<Id>) => Place) {
  return (id: Id) => {
    const table = tables.find((one) => one.id === id)
    return table === undefined ? undefined : placeOf(table)
  }
}

/** The layers as they are written: a mark inside a marked folder goes with the folder. */
function asSaved(data: AccessData, parts: Partial<LakeAccess>): Partial<LakeAccess> {
  const { bronze, silver, gold } = parts
  const { lake } = data
  return {
    ...(bronze && {
      bronze: tablesOf(sentOf('bronze', stateOf(bronze), byId(lake.bronze, copiedPlace('bronze')))),
    }),
    ...(silver && {
      silver: tablesOf(sentOf('silver', stateOf(silver), byId(lake.silver, copiedPlace('silver')))),
    }),
    ...(gold && {
      gold: modelsOf(sentOf('gold', goldStateOf(gold), byId(lake.gold, modelPlace))),
    }),
  }
}

/** The lake's three layers for one target: the changed ones are sent as one change. */
export function LakeChoice(
  props: Readonly<{
    companyId: CompanyId
    data: AccessData
    target: Target
    start: LakeAccess
    there: boolean
  }>,
) {
  const { t } = useTranslation('access')
  const notice = useNotice()
  const { companyId, data, target } = props
  const { lake } = data
  function send(variables: EditVariables<typeof setLakeAccess>) {
    const { body } = variables
    const set = asSaved(data, body.set)
    return sendLakeAccess.mutationFn({ ...variables, body: { ...body, set } })
  }
  const edit = useEdit(
    setLakeAccess,
    { mutationKey: sendLakeAccess.mutationKey, mutationFn: send },
    { params: { companyId }, body: { to: target.to, place: { kind: 'LAKE' } } },
    props.start,
    props.there,
  )
  const bronze = stateOf(edit.value.bronze)
  const silver = stateOf(edit.value.silver)
  const gold = goldStateOf(edit.value.gold)
  const noTable = lake.bronze.length + lake.silver.length + lake.gold.length === 0
  const each = { data, target }

  async function save() {
    if (await edit.save()) notice({ title: t('saved') })
  }

  if (!props.there) return <LeftDraft name={t('data')} edit={edit} />

  return (
    <section aria-label={t('data')} className="flex flex-col gap-md">
      <SectionTitle>{t('data')}</SectionTitle>
      {noTable && <p className="text-text-2">{t('noTable')}</p>}
      <LayerChoice
        {...each}
        layer="bronze"
        tables={lake.bronze}
        placeOf={copiedPlace('bronze')}
        value={bronze}
        onValue={(next) => edit.set('bronze', tablesOf(next))}
      />
      <LayerChoice
        {...each}
        layer="silver"
        tables={lake.silver}
        placeOf={copiedPlace('silver')}
        value={silver}
        onValue={(next) => edit.set('silver', tablesOf(next))}
      />
      <LayerChoice
        {...each}
        layer="gold"
        tables={lake.gold}
        placeOf={modelPlace}
        value={gold}
        onValue={(next) => edit.set('gold', modelsOf(next))}
      />
      <Button
        size="sm"
        className="self-start"
        aria-label={t('saveDataAccess')}
        disabled={!edit.dirty || [bronze, silver, gold].some(isEmpty) || edit.write.isPending}
        onClick={() => void save().catch(shownOnScreen)}
      >
        {edit.write.isPending ? t('saving') : t('save')}
      </Button>
      {edit.write.isError && <SeenNotice error={edit.write.error} onSee={edit.reopen} />}
    </section>
  )
}
