import type {
  CompanyId,
  LakeLayer,
  ModelRunView,
  TreatedTable,
  TreatmentModel,
  TreatmentModelId,
} from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { AccessLink } from '../../../components/access-link.tsx'
import { Fact } from '../../../components/fact.tsx'
import { folderLinks } from '../../../components/folder-links.tsx'
import { List, Row } from '../../../components/list.tsx'
import type { ObjectTab } from '../../../components/object-page.tsx'
import { ObjectColumn, ObjectPage, ObjectPath } from '../../../components/object-page.tsx'
import { SqlName } from '../../../components/sql-name.tsx'
import { Empty, NotFound, ReadFailure } from '../../../components/states.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { Separator } from '../../../components/ui/separator.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { HubFailure } from '../../../platform/hub.ts'
import { i18n, textOf } from '../../../platform/i18n.ts'
import { folderOf, levelName, sqlNameOf } from '../../../platform/lake-folders.ts'
import { tabOf } from '../../../platform/table-search.ts'
import { copiedTablesQuery, treatmentModelQuery, useTreatedTables } from '../api/queries.ts'
import { useMay } from '../utils/may.ts'
import { swapFailed } from '../utils/quality-sentences.ts'
import { activeValue, runText, tabName, versionLine } from '../utils/run-sentences.ts'
import { BusinessTab, TreatedTab } from '../utils/tabs.ts'
import { Reads, Sql } from './approve.tsx'
import { Note, useModelHeader } from './model-header.tsx'
import { MoveButton, WhoMoves } from './move-table.tsx'
import { Moved } from './moved-table.tsx'
import { ProposeChange } from './new-treatment.tsx'
import { Refs } from './table-refs.tsx'
import type { Treated } from './treated-columns.tsx'
import { Columns } from './treated-columns.tsx'
import { Tests } from './treated-tests.tsx'

const route = getRouteApi('/_app/$company/data/$layer/$table')

/** The Explorar link of a table (`<area>.<name>`), which the route file gives (web W6). */
type Explore = (table: string) => ReactNode

/** Dados, the layer, the table's folders and, once it is read, the table. */
function Path(props: { layer: LakeLayer; name?: string | undefined; here?: string | undefined }) {
  const { layer, name } = props
  const folder = name === undefined ? null : folderOf(name)
  return <ObjectPath links={folderLinks({ layer, folder })} here={props.here} />
}

/** The colour of a run's line: a failure is red wherever the line shows. */
function failure(run: ModelRunView | null | undefined): string {
  return run?.status === 'FAILED' || run?.status === 'HELD' ? 'text-danger-text' : 'tabular-nums'
}

/** The tabs of a page in the order its address names them, each with its label and its panel. */
function tabsOf<Name extends Parameters<typeof tabName>[0]>(
  names: readonly Name[],
  panels: Record<Name, ReactNode>,
): ObjectTab<Name>[] {
  return names.map((id) => ({ id, label: tabName(id), content: panels[id] }))
}

/** The tabs while the page loads: the strip of tabs and the body under it. */
function TabsSkeleton() {
  return (
    <div className="flex flex-col gap-md">
      <div>
        <div className="flex gap-md pb-sm">
          {[0, 1, 2, 3].map((tab) => (
            <Skeleton key={tab} className="h-6 w-20" />
          ))}
        </div>
        <Separator />
      </div>
      <Skeleton className="h-24 w-full" />
    </div>
  )
}

function TreatedBody(props: {
  companyId: CompanyId
  table: Treated
  path: ReactNode
  explore: Explore
}) {
  const { companyId, table } = props
  const may = useMay()
  const tab = tabOf(TreatedTab, route.useSearch().tab) ?? 'overview'
  const navigate = route.useNavigate()
  // The copy keeps its name when the table moves: it is found by the id the entry carries.
  const copy = useQuery(copiedTablesQuery(companyId)).data?.find((one) => one.id === table.id)
  return (
    <ObjectPage
      path={props.path}
      header={{
        title: textOf(table.label),
        actions: (
          <>
            {props.explore(sqlNameOf('silver', table.name))}
            <AccessLink may={may.manageDataGrants} layer="silver" table={table.name} />
            <MoveButton
              companyId={companyId}
              layer="silver"
              table={table.name}
              onMoved={(name) =>
                void navigate({ params: { table: name }, search: {}, replace: true })
              }
            />
          </>
        ),
        description: (
          <>
            <SqlName name={sqlNameOf('silver', table.name)} />
            <p className="text-text-2">{textOf(table.description)}</p>
            <Note companyId={companyId} table={table} />
            <WhoMoves />
          </>
        ),
      }}
      tabs={tabsOf(TreatedTab.options, {
        overview: (
          <dl className="flex flex-col">
            {!swapFailed(table) && (
              <Fact label={i18n.t('treatment:lastRun')}>
                <span className={failure(table.lastRun)}>{runText(table.lastRun)}</span>
              </Fact>
            )}
          </dl>
        ),
        columns: <Columns table={table} />,
        quality: (
          <Tests
            companyId={companyId}
            is={(one) => one.layer === 'silver' && one.name === table.name}
          />
        ),
        from: (
          <Refs
            companyId={companyId}
            refs={copy === undefined ? [] : [{ layer: 'bronze', table: copy.name }]}
            none={i18n.t('treatment:nothingRead')}
          />
        ),
        readBy: (
          <Refs companyId={companyId} refs={table.readBy} none={i18n.t('treatment:noReader')} />
        ),
      })}
      tab={tab}
      onTab={(next) => void navigate({ search: { tab: next }, replace: true })}
    />
  )
}

/** One treated table of a system: its last run and the Colunas, De onde vem and Quem lê tabs. */
export function TreatedTablePage({ explore }: { explore: Explore }) {
  const { companyId } = route.useRouteContext()
  const { table: name } = route.useParams()
  const may = useMay()
  const treated = useTreatedTables(companyId)
  const table = treated.data?.tables.find(
    (one): one is Treated => one.layer === 'silver' && one.name === name,
  )
  const way = <Path layer="silver" name={name} here={table && textOf(table.label)} />
  const failed = treated.isError && (
    <ReadFailure text={i18n.t('treatment:readFailed')} onRetry={() => void treated.refetch()} />
  )
  if (may.proposeTreatment && table !== undefined) {
    const path = (
      <>
        {way}
        {failed}
      </>
    )
    return <TreatedBody companyId={companyId} table={table} path={path} explore={explore} />
  }
  return (
    <ObjectColumn path={way}>
      {!may.proposeTreatment && <p className="font-medium">{i18n.t('treatment:noAccess')}</p>}
      {may.proposeTreatment && (
        <>
          {/* A table just moved is not in the list until it is read again. */}
          {(treated.isPending || treated.isFetching) && <TabsSkeleton />}
          {failed}
          {treated.isSuccess && !treated.isFetching && (
            <Moved
              companyId={companyId}
              layer="silver"
              table={name}
              missing={<Empty>{i18n.t('treatment:notHereAnymore')}</Empty>}
            />
          )}
        </>
      )}
    </ObjectColumn>
  )
}

type Model = Extract<TreatedTable, { layer: 'gold' }>

function ModelBody(props: {
  companyId: CompanyId
  modelId: TreatmentModelId
  data: TreatmentModel
  entry: Model | undefined
  path: ReactNode
  explore: Explore
}) {
  const { companyId, modelId, data, entry } = props
  const may = useMay()
  const { active, proposal } = data
  const shown = active ?? proposal
  const tab = tabOf(BusinessTab, route.useSearch().tab) ?? 'overview'
  const navigate = route.useNavigate()
  const propose = may.proposeTreatment && (
    <ProposeChange
      companyId={companyId}
      modelId={modelId}
      sql={shown?.sql ?? ''}
      tests={shown?.tests ?? []}
      description={data.description}
    />
  )
  return (
    <ObjectPage
      path={props.path}
      header={useModelHeader({ ...props, propose, grants: may.manageDataGrants })}
      tabs={tabsOf(BusinessTab.options, {
        overview: (
          <div className="flex flex-col gap-lg">
            <dl className="flex flex-col">
              <Fact label={i18n.t('treatment:active')}>
                {active === null ? i18n.t('treatment:noActive') : activeValue(active)}
              </Fact>
              {active !== null && !(entry !== undefined && swapFailed(entry)) && (
                <Fact label={i18n.t('treatment:lastRun')}>
                  <span className={failure(entry?.lastRun)}>{runText(entry?.lastRun ?? null)}</span>
                </Fact>
              )}
            </dl>
            {proposal !== null && (
              <div className="flex flex-col gap-sm">
                <Badge tone="warning" className="w-fit">
                  {i18n.t('treatment:proposal')}
                </Badge>
                <Reads companyId={companyId} inputs={proposal.inputs} />
              </div>
            )}
          </div>
        ),
        sql: shown === null ? null : <Sql sql={shown.sql} />,
        quality: (
          <Tests
            companyId={companyId}
            is={(one) => one.layer === 'gold' && one.id === modelId}
            action={propose}
          />
        ),
        from: (
          <Refs
            companyId={companyId}
            refs={shown?.inputs ?? []}
            none={i18n.t('treatment:nothingRead')}
          />
        ),
        readBy: (
          <Refs
            companyId={companyId}
            refs={entry?.readBy ?? []}
            none={i18n.t('treatment:noReader')}
          />
        ),
        versions: (
          <List>
            {data.versions.map((version) => (
              <Row key={version.number}>
                <div className="flex flex-wrap items-center gap-x-md gap-y-xs px-sm py-md">
                  <span className="font-medium">
                    {i18n.t('treatment:version.number', { number: version.number })}
                  </span>
                  {version.number === active?.number && (
                    <Badge tone="success">{i18n.t('treatment:active')}</Badge>
                  )}
                  <span className="text-text-2">{versionLine(version)}</span>
                </div>
              </Row>
            ))}
          </List>
        ),
      })}
      tab={tab}
      onTab={(next) => void navigate({ search: { tab: next }, replace: true })}
    />
  )
}

/** One treatment of the company, once the list has said which model the name is. */
function ModelPage(props: { companyId: CompanyId; entry: Model; explore: Explore }) {
  const { companyId, entry } = props
  const model = useQuery(treatmentModelQuery(companyId, entry.id))
  const way = (
    <Path layer="gold" name={model.data?.name ?? entry.name} here={levelName(entry.name)} />
  )
  if (model.error instanceof HubFailure && model.error.code === 'NOT_FOUND') return <NotFound />
  const failed = model.isError && (
    <ReadFailure text={i18n.t('treatment:readFailed')} onRetry={() => void model.refetch()} />
  )
  if (model.data !== undefined) {
    const path = (
      <>
        {way}
        {failed}
      </>
    )
    return (
      <ModelBody
        companyId={companyId}
        modelId={entry.id}
        data={model.data}
        entry={entry}
        path={path}
        explore={props.explore}
      />
    )
  }
  return (
    <ObjectColumn path={way}>
      {model.isPending && <TabsSkeleton />}
      {failed}
    </ObjectColumn>
  )
}

/** One treatment of the company: its bound version, the proposal that waits, the SQL, what it reads, who reads it and the Versões tab. */
export function BusinessModelPage({ explore }: { explore: Explore }) {
  const { companyId } = route.useRouteContext()
  const { table: name } = route.useParams()
  const treated = useTreatedTables(companyId)
  const may = useMay()
  const entry = treated.data?.tables.find(
    (one): one is Model => one.layer === 'gold' && one.name === name,
  )
  if (may.proposeTreatment && entry !== undefined) {
    return <ModelPage companyId={companyId} entry={entry} explore={explore} />
  }
  const way = <Path layer="gold" name={name} here={levelName(name)} />
  // A table just moved is not in the list until it is read again.
  const reading = treated.isPending || treated.isFetching
  return (
    <ObjectColumn path={way}>
      {!may.proposeTreatment && <p className="font-medium">{i18n.t('treatment:noAccess')}</p>}
      {may.proposeTreatment && (
        <>
          {reading && <TabsSkeleton />}
          {treated.isError && (
            <ReadFailure
              text={i18n.t('treatment:readFailed')}
              onRetry={() => void treated.refetch()}
            />
          )}
          {treated.isSuccess && !reading && (
            <Moved companyId={companyId} layer="gold" table={name} missing={<NotFound />} />
          )}
        </>
      )}
    </ObjectColumn>
  )
}
