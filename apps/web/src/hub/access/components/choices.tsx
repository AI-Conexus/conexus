import type {
  CompanyId,
  ConnectionAccess,
  ConnectionId,
  GrantTo,
  LakeAccess,
  LakeFolder,
  LakeTableId,
  OperationId,
  TreatmentModelId,
} from '@conexus/hub-api'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { SectionTitle } from '../../../components/list.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Checkbox } from '../../../components/ui/checkbox.tsx'
import { useNotice } from '../../../components/ui/notice.tsx'
import { ChoiceSelect } from '../../../components/ui/select.tsx'
import { Separator } from '../../../components/ui/separator.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { sendConnectionAccess, sendLakeAccess } from '../api/queries.ts'

export type Target = Readonly<{ key: string; to: GrantTo; label: string }>
type Tool = Readonly<{ id: OperationId; label: string }>
type Subject = Readonly<{ id: string; label: string; tools: readonly Tool[] }>
export type System = Readonly<{ id: ConnectionId; name: string; subjects: readonly Subject[] }>
type Choice<Id> = Readonly<{ id: Id; label: string }>
export type Lake = Readonly<{
  bronze: readonly Choice<LakeTableId>[]
  silver: readonly Choice<LakeTableId>[]
  gold: readonly Choice<TreatmentModelId>[]
}>
export type LayerKind = 'NONE' | 'LAYER' | 'SOME'

function connectionChoices() {
  return [
    { value: 'NONE', label: i18n.t('access:level.none') },
    { value: 'READ', label: i18n.t('access:level.read') },
    { value: 'WRITE', label: i18n.t('access:level.write') },
    { value: 'TOOLS', label: i18n.t('access:level.tools') },
  ]
}
function layerChoices() {
  return [
    { value: 'NONE', label: i18n.t('access:level.none') },
    { value: 'LAYER', label: i18n.t('access:level.layer') },
    { value: 'SOME', label: i18n.t('access:level.tables') },
  ]
}

function toggled<T>(list: readonly T[], item: T, on: boolean): T[] {
  return on ? [...list, item] : list.filter((each) => each !== item)
}

function layerKindOf(access: LakeAccess[keyof LakeAccess]): LayerKind {
  return access.kind === 'NONE' || access.kind === 'LAYER' ? access.kind : 'SOME'
}

function connectionKindOf(value: string | null): ConnectionAccess['kind'] {
  return value === 'READ' || value === 'WRITE' || value === 'TOOLS' ? value : 'NONE'
}

function layerChoiceOf(value: string | null): LayerKind {
  return value === 'LAYER' || value === 'SOME' ? value : 'NONE'
}

function Box(props: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex min-w-0 items-center gap-sm">
      <Checkbox aria-label={props.label} checked={props.checked} onCheckedChange={props.onChange} />
      <span className="wrap-anywhere">{props.label}</span>
    </div>
  )
}

/** One system for one target: what it sends replaces what stood, as one change. */
export function SystemChoice(props: {
  companyId: CompanyId
  target: Target
  system: System
  start: ConnectionAccess
}) {
  const { companyId, target, system, start } = props
  const [kind, setKind] = useState(start.kind)
  const [chosen, setChosen] = useState<readonly OperationId[]>(
    start.kind === 'TOOLS' ? start.operations : [],
  )
  const notice = useNotice()
  // On the write itself: the choice starts again once the Hub's list comes back.
  const send = useMutation({
    ...sendConnectionAccess,
    onSuccess: () => notice({ title: i18n.t('access:saved') }),
  })
  const kit = new Set(system.subjects.flatMap((subject) => subject.tools.map((tool) => tool.id)))
  const gone = chosen.filter((operation) => !kit.has(operation))
  const access: ConnectionAccess = kind === 'TOOLS' ? { kind, operations: [...chosen] } : { kind }
  const unchanged = JSON.stringify(access) === JSON.stringify(start)
  return (
    <div>
      <section aria-label={system.name} className="flex flex-col gap-sm py-md">
        <div className="flex flex-wrap items-center justify-between gap-sm">
          <span className="wrap-anywhere">{system.name}</span>
          <ChoiceSelect
            label={i18n.t('access:accessTo', { name: system.name })}
            value={kind}
            items={connectionChoices()}
            onValueChange={(value) => setKind(connectionKindOf(value))}
            className="w-full md:w-64"
          />
        </div>
        {kind === 'TOOLS' && (
          <div className="flex flex-col gap-xs">
            {system.subjects.map((subject) => (
              <fieldset key={subject.id} className="flex flex-col gap-xs pt-sm">
                <legend className="text-eyebrow text-text-2">{subject.label}</legend>
                {subject.tools.map((tool) => (
                  <Box
                    key={tool.id}
                    label={tool.label}
                    checked={chosen.includes(tool.id)}
                    onChange={(on) => setChosen(toggled(chosen, tool.id, on))}
                  />
                ))}
              </fieldset>
            ))}
            {gone.map((operation) => (
              <div key={operation} className="flex flex-wrap items-center gap-sm">
                <span className="text-text-2">{i18n.t('access:toolGone')}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={i18n.t('access:removeTool', { operation })}
                  onClick={() => setChosen(toggled(chosen, operation, false))}
                >
                  {i18n.t('access:remove')}
                </Button>
              </div>
            ))}
          </div>
        )}
        <Button
          size="sm"
          className="self-start"
          aria-label={i18n.t('access:saveAccessTo', { name: system.name })}
          disabled={unchanged || (kind === 'TOOLS' && chosen.length === 0) || send.isPending}
          onClick={() =>
            send.mutate({
              params: { companyId },
              body: { to: target.to, connectionId: system.id, access },
            })
          }
        >
          {send.isPending ? i18n.t('access:saving') : i18n.t('access:save')}
        </Button>
        {send.isError && <Alert tone="danger">{sentenceOf(send.error)}</Alert>}
      </section>
      <Separator />
    </div>
  )
}

/** One layer's choice: nothing, the whole layer, or the tables marked. */
function LayerChoice<Id extends string>(props: {
  label: string
  kind: LayerKind
  onKind: (kind: LayerKind) => void
  tables: readonly Choice<Id>[]
  chosen: readonly Id[]
  onChosen: (chosen: Id[]) => void
}) {
  return (
    <div className="flex flex-col gap-sm">
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <span>{props.label}</span>
        <ChoiceSelect
          label={i18n.t('access:accessToLayer', { layer: props.label })}
          value={props.kind}
          items={layerChoices()}
          onValueChange={(value) => props.onKind(layerChoiceOf(value))}
          className="w-full md:w-64"
        />
      </div>
      {props.kind === 'SOME' &&
        props.tables.map((table) => (
          <Box
            key={table.id}
            label={table.label}
            checked={props.chosen.includes(table.id)}
            onChange={(on) => props.onChosen(toggled(props.chosen, table.id, on))}
          />
        ))}
    </div>
  )
}

/** The folders a layer's marks hold, which this screen keeps as they stand (#2046). */
function foldersOf(access: LakeAccess[keyof LakeAccess]): LakeFolder[] {
  return access.kind === 'FOLDERS' ? [...access.folders] : []
}

function tableIdsOf(access: LakeAccess['bronze']): LakeTableId[] {
  return access.kind === 'TABLES' || access.kind === 'FOLDERS' ? access.tables : []
}

function modelIdsOf(access: LakeAccess['gold']): TreatmentModelId[] {
  return access.kind === 'MODELS' || access.kind === 'FOLDERS' ? access.models : []
}

function tablesOf(
  kind: LayerKind,
  tables: readonly LakeTableId[],
  folders: LakeFolder[],
): LakeAccess['bronze'] {
  if (kind !== 'SOME') return { kind }
  return folders.length > 0
    ? { kind: 'FOLDERS', folders, tables: [...tables] }
    : { kind: 'TABLES', tables: [...tables] }
}

function modelsOf(
  kind: LayerKind,
  models: readonly TreatmentModelId[],
  folders: LakeFolder[],
): LakeAccess['gold'] {
  if (kind !== 'SOME') return { kind }
  return folders.length > 0
    ? { kind: 'FOLDERS', folders, models: [...models] }
    : { kind: 'MODELS', models: [...models] }
}

/** The lake's three layers for one target, sent as one change. */
export function LakeChoice(props: {
  companyId: CompanyId
  target: Target
  lake: Lake
  start: LakeAccess
}) {
  const { companyId, target, lake, start } = props
  const [bronze, setBronze] = useState(layerKindOf(start.bronze))
  const [silver, setSilver] = useState(layerKindOf(start.silver))
  const [gold, setGold] = useState(layerKindOf(start.gold))
  const [bronzeIds, setBronzeIds] = useState<readonly LakeTableId[]>(tableIdsOf(start.bronze))
  const [silverIds, setSilverIds] = useState<readonly LakeTableId[]>(tableIdsOf(start.silver))
  const [goldIds, setGoldIds] = useState<readonly TreatmentModelId[]>(modelIdsOf(start.gold))
  const notice = useNotice()
  const send = useMutation({
    ...sendLakeAccess,
    onSuccess: () => notice({ title: i18n.t('access:saved') }),
  })
  const access: LakeAccess = {
    bronze: tablesOf(bronze, bronzeIds, foldersOf(start.bronze)),
    silver: tablesOf(silver, silverIds, foldersOf(start.silver)),
    gold: modelsOf(gold, goldIds, foldersOf(start.gold)),
  }
  const emptyChoice =
    (bronze === 'SOME' && bronzeIds.length === 0) ||
    (silver === 'SOME' && silverIds.length === 0) ||
    (gold === 'SOME' && goldIds.length === 0)
  const unchanged = JSON.stringify(access) === JSON.stringify(start)
  const noTable = lake.bronze.length + lake.silver.length + lake.gold.length === 0
  return (
    <section aria-label={i18n.t('access:data')} className="flex flex-col gap-md">
      <SectionTitle>{i18n.t('access:data')}</SectionTitle>
      {noTable && <p className="text-text-2">{i18n.t('access:noTable')}</p>}
      <LayerChoice
        label={layerName('bronze')}
        kind={bronze}
        onKind={setBronze}
        tables={lake.bronze}
        chosen={bronzeIds}
        onChosen={setBronzeIds}
      />
      <LayerChoice
        label={layerName('silver')}
        kind={silver}
        onKind={setSilver}
        tables={lake.silver}
        chosen={silverIds}
        onChosen={setSilverIds}
      />
      <LayerChoice
        label={layerName('gold')}
        kind={gold}
        onKind={setGold}
        tables={lake.gold}
        chosen={goldIds}
        onChosen={setGoldIds}
      />
      <Button
        size="sm"
        className="self-start"
        aria-label={i18n.t('access:saveDataAccess')}
        disabled={unchanged || emptyChoice || send.isPending}
        onClick={() =>
          send.mutate({ params: { companyId }, body: { to: target.to, lake: access } })
        }
      >
        {send.isPending ? i18n.t('access:saving') : i18n.t('access:save')}
      </Button>
      {send.isError && <Alert tone="danger">{sentenceOf(send.error)}</Alert>}
    </section>
  )
}

/** The main tab: choose a group, the whole company or a person, then their systems and data. */
