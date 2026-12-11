import type { CatalogTable, CompanyId } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SectionTitle } from '../../../components/list.tsx'
import { PageHeader } from '../../../components/page-header.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { catalogQuery, firstRowsQuery, useShownTables } from '../api/queries.ts'
import { answerSentence } from '../utils/answer-sentence.ts'
import type { TreatmentButton } from '../utils/treatment-button.ts'
import { Answer } from './answer.tsx'
import { QueryForm } from './query-form.tsx'
import { SavedQueries } from './saved-queries.tsx'
import { TableList } from './table-list.tsx'

function FirstRows({ companyId, table }: { companyId: CompanyId; table: CatalogTable }) {
  const rows = useQuery(firstRowsQuery(companyId, table.table))
  return (
    <section className="flex min-w-0 flex-col gap-sm">
      <SectionTitle>{table.label}</SectionTitle>
      <span className="wrap-anywhere font-mono text-fact text-text-2">{table.table}</span>
      {rows.isPending && <Skeleton className="h-48 w-full" />}
      {rows.isError && (
        <ReadFailure text={sentenceOf(rows.error)} onRetry={() => void rows.refetch()} />
      )}
      {rows.isSuccess && <Answer answer={rows.data} verb="TABLE" label={table.label} />}
    </section>
  )
}

/** A saved query tapped while a table was chosen; `times` starts the field over at each tap. */
type Opened = { sql: string; on: string | undefined; times: number }

/** The chosen table, or what stands in its place, over the query a person writes. */
function Pane(props: {
  companyId: CompanyId
  tables: readonly CatalogTable[]
  chosen: string | undefined
  opened: Opened | undefined
  treatmentButton: TreatmentButton
}) {
  const { companyId, chosen, opened } = props
  const { t } = useTranslation('explorer')
  const table = props.tables.find((one) => one.table === chosen)
  return (
    <div className="flex min-w-0 flex-col gap-xl">
      {chosen === undefined && <Empty>{t('table.nothing')}</Empty>}
      {chosen !== undefined && table === undefined && (
        <Alert tone="danger">{answerSentence({ kind: 'NOT_IN_CATALOG' }, 'TABLE')}</Alert>
      )}
      {table !== undefined && <FirstRows companyId={companyId} table={table} />}
      <QueryForm
        key={opened?.times ?? 0}
        companyId={companyId}
        start={opened?.sql ?? (table === undefined ? '' : `select * from ${table.table} limit 200`)}
        treatmentButton={props.treatmentButton}
      />
    </div>
  )
}

function Body(props: {
  companyId: CompanyId
  chosen: string | undefined
  treatmentButton: TreatmentButton
}) {
  const { companyId, chosen } = props
  const { t } = useTranslation('explorer')
  const catalog = useQuery(catalogQuery(companyId))
  const [opened, setOpened] = useState<Opened>()
  const listed = catalog.data?.kind === 'CATALOG' ? catalog.data.tables : []
  const { tables, naming } = useShownTables(companyId, listed)
  // Choosing another table leaves the saved query behind.
  if (opened !== undefined && opened.on !== chosen) setOpened(undefined)
  function retry() {
    void catalog.refetch()
  }
  if (catalog.isPending) return <Skeleton className="h-48 w-full" />
  if (catalog.isError) return <ReadFailure text={sentenceOf(catalog.error)} onRetry={retry} />
  if (catalog.data.kind === 'CATALOG_UNAVAILABLE') {
    return <ReadFailure text={answerSentence(catalog.data, 'TABLE')} onRetry={retry} />
  }
  if (naming) return <Skeleton className="h-48 w-full" />
  if (tables.length === 0) return <Empty>{t('list.empty')}</Empty>
  return (
    <div className="grid grid-cols-1 gap-xl md:grid-cols-[14rem_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-xl">
        <SavedQueries
          companyId={companyId}
          onOpen={(sql) => setOpened({ sql, on: chosen, times: (opened?.times ?? 0) + 1 })}
        />
        <TableList companyId={companyId} tables={tables} chosen={chosen} />
      </div>
      {/* Another table starts its own query and result. */}
      <Pane
        key={chosen ?? ''}
        companyId={companyId}
        tables={tables}
        chosen={chosen}
        opened={opened}
        treatmentButton={props.treatmentButton}
      />
    </div>
  )
}

/** The Explorer: the person's lake tables beside the first rows of one and a query of their own. */
export function Explorer(props: {
  companyId: CompanyId
  table: string | undefined
  treatmentButton: TreatmentButton
}) {
  const { t } = useTranslation('explorer')
  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-xl">
      <PageHeader title={t('title')} />
      <Body
        companyId={props.companyId}
        chosen={props.table}
        treatmentButton={props.treatmentButton}
      />
    </div>
  )
}
