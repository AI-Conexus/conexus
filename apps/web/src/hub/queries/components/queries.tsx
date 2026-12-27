import type { CompanyId, SavedQuery, SavedQueryId } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { PanelLeftIcon, PlusIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../../../components/page-header.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { Button, buttonVariants } from '../../../components/ui/button.tsx'
import { useSidebar } from '../../../components/ui/sidebar.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { savedQueriesQuery } from '../api/queries.ts'
import { askEdit, onEdit } from '../utils/edits.ts'
import type { TreatmentButton } from '../utils/treatment-button.ts'
import { QueryForm } from './query-form.tsx'

/** The text a page starts from: the saved query asked for, or a table's first rows, or nothing. */
function startOf(saved: SavedQuery | undefined, table: string | undefined): string {
  if (saved !== undefined) return saved.sql
  return table === undefined ? '' : `select * from ${table} limit 100`
}

/** "+ Nova": a blank query, also when the page is already the blank one. */
function Fresh() {
  const { t } = useTranslation('queries')
  return (
    <Link
      from="/$company"
      to="/$company/data/queries"
      search={{}}
      className={buttonVariants({ variant: 'ghost' })}
      onClick={() => askEdit({ kind: 'start' })}
    >
      <PlusIcon aria-hidden="true" />
      {t('new')}
    </Link>
  )
}

/** On a phone the panel is a drawer; this opens it over the page, on its Consultas and Tabelas. */
function OpenPanel() {
  const { t } = useTranslation('queries')
  const { setOpenMobile } = useSidebar()
  return (
    <Button className="self-start md:hidden" onClick={() => setOpenMobile(true)}>
      <PanelLeftIcon aria-hidden="true" />
      {t('openPanel')}
    </Button>
  )
}

function Page(props: {
  companyId: CompanyId
  table: string | undefined
  saved: SavedQuery | undefined
  all: readonly SavedQuery[]
  treatmentButton: TreatmentButton
}) {
  const { t } = useTranslation('queries')
  const [times, setTimes] = useState(0)
  // "+ Nova" starts the text over, whichever query was on screen.
  useEffect(() => onEdit((edit) => edit.kind === 'start' && setTimes((before) => before + 1)), [])
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-md overflow-y-auto pt-lg">
      <div className="flex flex-col gap-md px-lg md:px-xl">
        <PageHeader
          title={props.saved?.name ?? t('newTitle')}
          align="center"
          mark={
            props.saved === undefined ? undefined : <Badge className="px-1.5">{t('isSaved')}</Badge>
          }
          actions={<Fresh />}
        />
        <OpenPanel />
      </div>
      {/* Another query, or another table, starts its own text and result. */}
      <QueryForm
        key={`${props.saved?.id ?? ''}/${props.table ?? ''}/${times}`}
        companyId={props.companyId}
        start={startOf(props.saved, props.table)}
        saved={props.all}
        treatmentButton={props.treatmentButton}
      />
    </div>
  )
}

/** Consultas: the query a person writes or opens from the panel, and what the lake answers it. */
export function Queries(props: {
  companyId: CompanyId
  table: string | undefined
  saved: SavedQueryId | undefined
  treatmentButton: TreatmentButton
}) {
  const saved = useQuery(savedQueriesQuery(props.companyId))
  // A saved query asked for in the address needs the list; a blank or table-started page does not.
  if (props.saved !== undefined) {
    if (saved.isPending) return <Skeleton className="h-48 w-full" />
    if (saved.isError) {
      return <ReadFailure text={sentenceOf(saved.error)} onRetry={() => void saved.refetch()} />
    }
  }
  const all = saved.data?.queries ?? []
  return (
    <Page
      companyId={props.companyId}
      table={props.table}
      saved={all.find((query) => query.id === props.saved)}
      all={all}
      treatmentButton={props.treatmentButton}
    />
  )
}
