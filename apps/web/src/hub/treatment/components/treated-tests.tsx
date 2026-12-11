import type { CompanyId, TestView, TreatedTable } from '@conexus/hub-api'
import type { ReactNode } from 'react'
import { List, Row } from '../../../components/list.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { i18n } from '../../../platform/i18n.ts'
import { useTreatedTables } from '../api/queries.ts'
import { levelName, resultText, testName } from '../utils/quality-sentences.ts'

function toneOf({ test, last }: TestView) {
  if (last === null) return 'neutral'
  if (last.outcome === 'PASS') return 'success'
  return test.level === 'BLOCK' ? 'danger' : 'warning'
}

function Line(props: { view: TestView; tables: readonly TreatedTable[] }) {
  const { test, origin, last } = props.view
  return (
    <Row>
      <div className="flex flex-wrap items-center gap-x-md gap-y-xs px-sm py-md">
        <span className="min-w-0 basis-full wrap-anywhere sm:grow sm:basis-0">
          {testName(test, props.tables)}
        </span>
        <Badge>{levelName(test.level)}</Badge>
        {origin === 'MOLD' && (
          <span className="text-text-2">{i18n.t('treatment:tests.fromTemplate')}</span>
        )}
        <Badge tone={toneOf(props.view)}>{resultText(test, last)}</Badge>
      </div>
    </Row>
  )
}

/**
 * The Qualidade tab: each test of the table `is` finds, with its level and its last result. Nothing is
 * edited here; `action` is what an empty table offers.
 */
export function Tests(props: {
  companyId: CompanyId
  is: (table: TreatedTable) => boolean
  action?: ReactNode
}) {
  const treated = useTreatedTables(props.companyId)
  if (treated.isPending) return <Skeleton className="h-24 w-full" />
  if (treated.isError) {
    return (
      <ReadFailure text={i18n.t('treatment:readFailed')} onRetry={() => void treated.refetch()} />
    )
  }
  const { lake, tables } = treated.data
  if (lake === 'OUTDATED') return <p className="font-medium">{i18n.t('treatment:outdatedLake')}</p>
  const tests = tables.find(props.is)?.tests ?? []
  if (tests.length === 0) {
    return (
      <div className="flex flex-col items-start gap-md">
        <Empty>{i18n.t('treatment:tests.noneOfTable')}</Empty>
        {props.action}
      </div>
    )
  }
  return (
    <List>
      {tests.map((view) => (
        <Line key={view.test.id} view={view} tables={tables} />
      ))}
    </List>
  )
}
