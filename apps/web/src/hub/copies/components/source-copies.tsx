import type { CompanyId, Connection, ConnectorEntry } from '@conexus/contracts'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { useLakeCopyRuns, useLakeTables } from '../../connectors/api/lake-queries.ts'
import { LakeCopyRuns } from '../../connectors/components/lake-copy-runs.tsx'
import { LakeTables } from '../../connectors/components/lake-tables.tsx'
import { useMay } from '../utils/member.ts'
import { SourceDay } from './source-day.tsx'
import { SourceFacts } from './source-facts.tsx'

/**
 * What a system the lake copies holds on its connection's page: its day, its tables, its copies and
 * its access, and beside them the facts of it. `readers` is who read its data, given only to who may
 * know it (security S49).
 */
export function SourceCopies(props: {
  companyId: CompanyId
  connection: Connection
  entry: ConnectorEntry
  access: ReactNode
  readers: ReactNode
  arrived: boolean
  choose: boolean
}) {
  const { t } = useTranslation('copies')
  const { t: own } = useTranslation('connectors')
  const { companyId, connection, entry } = props
  const lake = useLakeTables(companyId, connection.id)
  const runs = useLakeCopyRuns(companyId, connection.id)
  const may = useMay()
  const copied = lake.data?.tables.filter((table) => table.copy.kind === 'MARKED').length
  // The Hub sends who does not manage copies only the tables they read, and no fact of a copy
  // they read none of.
  if (!may.manageCopies && !(lake.data && lake.data.tables.length > 0)) {
    return (
      <div className="flex flex-col gap-xl lg:flex-row lg:items-start">
        <div className="flex min-w-0 flex-1 flex-col gap-lg">
          {/* Not read yet, or not read at all: neither says there is nothing of theirs. */}
          {lake.isPending && <Skeleton className="h-32 w-full" />}
          {lake.isError && (
            <ReadFailure text={sentenceOf(lake.error)} onRetry={() => void lake.refetch()} />
          )}
          {props.access}
        </div>
        <SourceFacts
          connection={connection}
          lake={undefined}
          copies={false}
          readers={props.readers}
          className="lg:w-80 lg:shrink-0"
        />
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-xl lg:flex-row lg:items-start">
      <Tabs defaultValue={props.arrived ? 'tables' : 'day'} className="min-w-0 flex-1">
        <TabsList>
          <TabsTrigger value="day">{t('sources.tabs.day')}</TabsTrigger>
          <TabsTrigger value="tables">
            {copied === undefined
              ? t('sources.tabs.tables')
              : t('sources.tabs.tablesCount', { count: copied })}
          </TabsTrigger>
          <TabsTrigger value="runs">
            {runs.data === undefined
              ? t('sources.tabs.runs')
              : t('sources.tabs.runsCount', { count: runs.data.length })}
          </TabsTrigger>
          <TabsTrigger value="access">{own('connection.access')}</TabsTrigger>
        </TabsList>
        <TabsContent value="day" className="mt-sm">
          <SourceDay
            companyId={companyId}
            connectionId={connection.id}
            entry={entry}
            tables={lake.data?.tables ?? []}
          />
        </TabsContent>
        {/* Kept mounted: marks chosen and not saved yet stay while the person looks elsewhere. */}
        <TabsContent value="tables" keepMounted className="mt-sm">
          <LakeTables
            companyId={companyId}
            connection={connection}
            entry={entry}
            read={lake}
            choose={props.choose}
          />
        </TabsContent>
        <TabsContent value="runs" className="mt-sm">
          <LakeCopyRuns
            companyId={companyId}
            connectionId={connection.id}
            system={entry.name}
            weekly={(lake.data?.nextFull ?? null) !== null}
          />
        </TabsContent>
        <TabsContent value="access" className="mt-sm">
          {props.access}
        </TabsContent>
      </Tabs>
      <SourceFacts
        connection={connection}
        lake={lake.data}
        copies
        readers={props.readers}
        className="lg:w-80 lg:shrink-0"
      />
    </div>
  )
}
