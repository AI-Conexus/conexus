import type { CompanyId, Connection, ConnectorEntry } from '@conexus/hub-api'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs.tsx'
import { useLakeCopyRuns, useLakeTables } from '../../connectors/api/lake-queries.ts'
import { LakeCopyRuns } from '../../connectors/components/lake-copy-runs.tsx'
import { LakeTables } from '../../connectors/components/lake-tables.tsx'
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
}) {
  const { t } = useTranslation('copies')
  const { t: own } = useTranslation('connectors')
  const { companyId, connection, entry } = props
  const lake = useLakeTables(companyId, connection.id)
  const runs = useLakeCopyRuns(companyId, connection.id)
  const copied = lake.data?.tables.filter((table) => table.copy.kind === 'MARKED').length
  return (
    <div className="flex flex-col gap-xl lg:flex-row lg:items-start">
      <Tabs defaultValue="day" className="min-w-0 flex-1">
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
          <LakeTables companyId={companyId} connection={connection} entry={entry} read={lake} />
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
        readers={props.readers}
        className="lg:w-80 lg:shrink-0"
      />
    </div>
  )
}
