import type { CompanyId, SavedQuery } from '@conexus/hub-api'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Trash2Icon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { AlertDialog, AlertDialogContent } from '../../../components/ui/alert-dialog.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { FieldError } from '../../../components/ui/field.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { deleteSavedQueryMutation, savedQueriesQuery } from '../api/queries.ts'
import { ListSection } from './list-section.tsx'

function DeleteQuery({ companyId, query }: { companyId: CompanyId; query: SavedQuery }) {
  const { t } = useTranslation('explorer')
  const client = useQueryClient()
  const remove = useMutation(deleteSavedQueryMutation(companyId))
  const [open, setOpen] = useState(false)
  function changeOpen(next: boolean) {
    // A refused delete may mean the query is already gone, so closing reads the list again.
    if (!next && remove.isError) {
      void client.invalidateQueries({ queryKey: savedQueriesQuery(companyId).queryKey })
    }
    remove.reset()
    setOpen(next)
  }
  function confirm() {
    remove.mutate(
      { params: { companyId, savedQueryId: query.id } },
      {
        onSuccess: () =>
          client.invalidateQueries({ queryKey: savedQueriesQuery(companyId).queryKey }),
      },
    )
  }
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('saved.deleteOne', { name: query.name })}
        onClick={() => setOpen(true)}
      >
        <Trash2Icon aria-hidden="true" />
      </Button>
      <AlertDialog open={open} onOpenChange={changeOpen}>
        <AlertDialogContent
          title={t('saved.delete')}
          description={t('saved.confirm', { name: query.name })}
        >
          <FieldError>{remove.isError ? sentenceOf(remove.error) : undefined}</FieldError>
          <div className="flex flex-wrap gap-md">
            <Button variant="danger-confirm" disabled={remove.isPending} onClick={confirm}>
              {t('saved.delete')}
            </Button>
            <Button disabled={remove.isPending} onClick={() => changeOpen(false)}>
              {t('saved.cancel')}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function List(props: { companyId: CompanyId; onOpen: (sql: string) => void }) {
  const { t } = useTranslation('explorer')
  const saved = useQuery(savedQueriesQuery(props.companyId))
  if (saved.isPending) return <Skeleton className="h-16 w-full" />
  if (saved.isError) {
    return <ReadFailure text={sentenceOf(saved.error)} onRetry={() => void saved.refetch()} />
  }
  if (saved.data.queries.length === 0) return <Empty>{t('saved.empty')}</Empty>
  return (
    <ul aria-label={t('saved.title')} className="flex flex-col">
      {saved.data.queries.map((query) => (
        <li key={query.id} className="flex items-center gap-xs">
          <Button
            variant="ghost"
            className="h-auto min-w-0 flex-1 justify-start text-left whitespace-normal wrap-anywhere"
            onClick={() => props.onOpen(query.sql)}
          >
            <span className="py-sm">{query.name}</span>
          </Button>
          <DeleteQuery companyId={props.companyId} query={query} />
        </li>
      ))}
    </ul>
  )
}

/** The queries the person kept, newest first; tapping one hands its SQL over without running it. */
export function SavedQueries(props: { companyId: CompanyId; onOpen: (sql: string) => void }) {
  const { t } = useTranslation('explorer')
  return (
    <ListSection title={t('saved.title')}>
      <List {...props} />
    </ListSection>
  )
}
