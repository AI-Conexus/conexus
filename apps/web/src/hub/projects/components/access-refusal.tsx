import { ChangedNotice } from '../../../components/changed-notice.tsx'
import { TableCell, TableRow } from '../../../components/ui/table.tsx'
import { useIsMobile } from '../../../platform/use-mobile.ts'

function bringIntoView(node: HTMLElement | null) {
  node?.scrollIntoView({ block: 'nearest' })
}

/** Comes into view as it appears: the row or button that sent the write may sit at the edge. */
export function SeenNotice(props: { error: unknown; onSee: () => void }) {
  return (
    <div ref={bringIntoView}>
      <ChangedNotice {...props} />
    </div>
  )
}

/** The refused write of one row, in a row of the people's table. */
export function Refusal({ error, onSee }: { error: unknown; onSee: () => void }) {
  const phone = useIsMobile()
  if (error === null) return null
  return (
    <TableRow>
      <TableCell colSpan={phone ? 1 : 3} className="whitespace-normal px-sm py-sm">
        <SeenNotice error={error} onSee={onSee} />
      </TableCell>
    </TableRow>
  )
}
