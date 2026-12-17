import type { CompanyId, SavedQuery } from '@conexus/hub-api'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { BookmarkIcon, Trash2Icon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { AlertDialog, AlertDialogContent } from '../../../components/ui/alert-dialog.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { FieldError } from '../../../components/ui/field.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { dayAndMonth } from '../../../platform/dates.ts'
import { sentenceOf } from '../../../platform/hub.ts'
import { deleteSavedQueryMutation, savedQueriesQuery } from '../api/queries.ts'

function DeleteQuery({ companyId, query }: { companyId: CompanyId; query: SavedQuery }) {
  const { t } = useTranslation('queries')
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
        size="icon-sm"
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

/** One saved query: its name, who saved it and when; the owner's also carries the way to delete it. */
function Line({ companyId, query }: { companyId: CompanyId; query: SavedQuery }) {
  const { t } = useTranslation('queries')
  return (
    <li className="group/saved flex items-center gap-xs">
      <Link
        from="/$company"
        to="/$company/data/queries"
        search={{ saved: query.id }}
        className="flex min-w-0 flex-1 items-start gap-sm rounded-control px-sm py-xs hover:bg-surface-3 data-[status=active]:bg-surface-3 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0"
      >
        <BookmarkIcon aria-hidden="true" />
        <span className="flex min-w-0 flex-col">
          <span className="wrap-anywhere">{query.name}</span>
          <span className="text-eyebrow text-text-2">
            {t('saved.by', { name: query.owner.name, when: dayAndMonth(query.createdAt) })}
          </span>
        </span>
      </Link>
      {query.mine && <DeleteQuery companyId={companyId} query={query} />}
    </li>
  )
}

function Group(props: { title: string; companyId: CompanyId; queries: readonly SavedQuery[] }) {
  if (props.queries.length === 0) return null
  return (
    <section className="flex flex-col gap-xs">
      <h3 className="px-sm text-eyebrow text-text-2">{props.title}</h3>
      <ul aria-label={props.title} className="flex flex-col">
        {props.queries.map((query) => (
          <Line key={query.id} companyId={props.companyId} query={query} />
        ))}
      </ul>
    </section>
  )
}

/** Salvas, as the panel draws them: the person's own, then the ones their company shares. */
export function SavedQueries({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('queries')
  const saved = useQuery(savedQueriesQuery(companyId))
  if (saved.isPending) return <Skeleton className="h-16 w-full" />
  if (saved.isError) {
    return <ReadFailure text={sentenceOf(saved.error)} onRetry={() => void saved.refetch()} />
  }
  const { queries } = saved.data
  if (queries.length === 0) return <Empty>{t('saved.empty')}</Empty>
  return (
    <div className="flex flex-col gap-md">
      <Group
        title={t('saved.mine')}
        companyId={companyId}
        queries={queries.filter((query) => query.mine)}
      />
      <Group
        title={t('saved.company')}
        companyId={companyId}
        queries={queries.filter((query) => !query.mine && query.shared)}
      />
    </div>
  )
}
