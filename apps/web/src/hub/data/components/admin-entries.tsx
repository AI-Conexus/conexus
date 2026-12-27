import type { AdminEntryView, CompanyId } from '@conexus/contracts'
import { useSuspenseQuery } from '@tanstack/react-query'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { Pager } from '../../../components/pager.tsx'
import { Empty } from '../../../components/states.tsx'
import { FramedTable, TableBody, TableCell, TableRow } from '../../../components/ui/table.tsx'
import { useIsMobile } from '../../../platform/use-mobile.ts'
import { adminEntriesQuery } from '../api/queries.ts'
import type { AdminNames } from '../utils/admin-sentences.ts'
import { actOf, actorOf } from '../utils/admin-sentences.ts'
import { whenOf } from '../utils/read-sentences.ts'

const SEPARATOR = ' · '

function columns(t: TFunction<'data'>) {
  return [
    { name: t('admin.columns.when'), width: 'lg:w-36' },
    { name: t('admin.columns.who'), leavesOnPhone: true, width: 'lg:w-48' },
    { name: t('admin.columns.what'), leavesOnPhone: true },
  ] as const
}

/** A phone keeps one cell of two lines, "quando · quem" over the act. */
function EntryRow(props: { line: AdminEntryView; names: AdminNames; phone: boolean; now: Date }) {
  const { line, names, phone, now } = props
  const when = whenOf(line.at, now)
  const act = actOf(line, names)
  if (phone) {
    return (
      <TableRow>
        <TableCell className="whitespace-normal px-sm">
          <span className="flex min-w-0 flex-col gap-xs">
            <span className="text-label text-text-2">{[when, actorOf(line)].join(SEPARATOR)}</span>
            <span className="wrap-anywhere">{act}</span>
          </span>
        </TableCell>
      </TableRow>
    )
  }
  return (
    <TableRow>
      <TableCell className="px-sm">{when}</TableCell>
      <TableCell className="truncate px-sm">{actorOf(line)}</TableCell>
      <TableCell className="whitespace-normal px-sm wrap-anywhere">{act}</TableCell>
    </TableRow>
  )
}

/** Registro, **Administração**: who changed people, access, connections and publication, newest first. */
export function AdminEntries(props: {
  companyId: CompanyId
  page: string | undefined
  names: AdminNames
}) {
  const { t } = useTranslation('data')
  const { companyId, page, names } = props
  const { data } = useSuspenseQuery(adminEntriesQuery(companyId, page))
  const phone = useIsMobile()
  const now = new Date()
  return (
    <div className="flex min-w-0 flex-col gap-lg">
      {data.entries.length === 0 ? (
        <Empty>{t('admin.empty')}</Empty>
      ) : (
        <FramedTable aria-label={t('admin.label')} columns={columns(t)} showHeader={!phone}>
          <TableBody>
            {data.entries.map((line) => (
              <EntryRow key={line.id} line={line} names={names} phone={phone} now={now} />
            ))}
          </TableBody>
        </FramedTable>
      )}
      <Pager next={data.next} param="page" page={page} list={t('admin.label')} />
    </div>
  )
}
