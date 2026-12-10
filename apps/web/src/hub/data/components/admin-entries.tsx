import type { AdminEntryView, CompanyId } from '@conexus/hub-api'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Pager } from '../../../components/pager.tsx'
import { Empty } from '../../../components/states.tsx'
import { FramedTable, TableBody, TableCell, TableRow } from '../../../components/ui/table.tsx'
import { useIsMobile } from '../../../platform/use-mobile.ts'
import type { AdminNames } from '../admin-text.ts'
import { ADMIN_TEXT, actOf, actorOf } from '../admin-text.ts'
import { adminEntriesQuery } from '../api/queries.ts'
import { whenOf } from '../text.ts'

const COLUMNS = [
  { name: 'Quando', width: 'lg:w-36' },
  { name: 'Quem', leavesOnPhone: true, width: 'lg:w-48' },
  { name: 'O que fez', leavesOnPhone: true },
] as const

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
            <span className="text-label text-text-2">
              {when} · {actorOf(line)}
            </span>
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
  const { companyId, page, names } = props
  const { data } = useSuspenseQuery(adminEntriesQuery(companyId, page))
  const phone = useIsMobile()
  const now = new Date()
  return (
    <div className="flex min-w-0 flex-col gap-lg">
      {data.entries.length === 0 ? (
        <Empty>{ADMIN_TEXT.empty}</Empty>
      ) : (
        <FramedTable aria-label="Administração" columns={COLUMNS} showHeader={!phone}>
          <TableBody>
            {data.entries.map((line) => (
              <EntryRow key={line.id} line={line} names={names} phone={phone} now={now} />
            ))}
          </TableBody>
        </FramedTable>
      )}
      <Pager next={data.next} param="page" page={page} list="Administração" />
    </div>
  )
}
