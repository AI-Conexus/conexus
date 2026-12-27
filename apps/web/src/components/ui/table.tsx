import type { ComponentProps } from 'react'
import { cn } from '../../lib/cn.ts'
import { useIsMobile } from '../../lib/use-mobile.ts'

// Copied from shadcn's base-nova `table`, painted with brand tokens: a header band and no hairline between rows. The rows keep their
// table display at every width, so a screen reader still hears a table on a phone.
export function Table({ className, ...props }: ComponentProps<'table'>) {
  return (
    <div data-slot="table-container" className="relative w-full overflow-x-auto">
      <table
        data-slot="table"
        className={cn('w-full caption-bottom text-body', className)}
        {...props}
      />
    </div>
  )
}

export function TableHeader({ className, ...props }: ComponentProps<'thead'>) {
  return (
    <thead
      data-slot="table-header"
      // The header is a band with rounded ends, under no pointer fill.
      className={cn(
        '[&_th]:bg-surface-3 [&_th:first-child]:rounded-l-control [&_th:last-child]:rounded-r-control [&_tr]:hover:bg-transparent',
        className,
      )}
      {...props}
    />
  )
}

export function TableBody({ className, ...props }: ComponentProps<'tbody'>) {
  return <tbody data-slot="table-body" className={className} {...props} />
}

export function TableRow({ className, ...props }: ComponentProps<'tr'>) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        'transition-colors duration-control [&>td:first-child]:rounded-l-control [&>td:last-child]:rounded-r-control [&>td]:transition-colors [&>td]:duration-control [&:hover>td]:bg-surface-3 data-[state=selected]:[&>td]:bg-surface-4',
        className,
      )}
      {...props}
    />
  )
}

export function TableHead({ className, ...props }: ComponentProps<'th'>) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        'h-control whitespace-nowrap px-(--cell-x,var(--spacing-md)) text-left align-middle font-medium text-label text-text-2',
        className,
      )}
      {...props}
    />
  )
}

export function TableCell({ className, ...props }: ComponentProps<'td'>) {
  return (
    <td
      data-slot="table-cell"
      // Room above and below a two-line cell keeps each row one group; a cell of buttons takes less,
      // so a one-line row stays `row-table`.
      className={cn(
        'h-row-table whitespace-nowrap px-(--cell-x,var(--spacing-md)) py-2.5 align-middle has-[button]:py-xs *:data-[slot=badge]:align-top',
        className,
      )}
      {...props}
    />
  )
}

/**
 * One column of a `FramedTable`'s header; `leavesOnPhone` columns move under the name there,
 * and `width` (a class, for `lg` and up) is shared by every table that names the column.
 */
export type FramedColumn = {
  name: string
  leavesOnPhone?: boolean
  width?: string
  align?: 'right'
}

// Inside the frame's `p-xs` the cells take `spacing.sm`, so the text stands 12px from the edge,
// where a bare table's `spacing.md` puts it under its title. A variable, so a screen's own cell
// padding still wins.
/** A settings table in its frame: white, its edge a shadow, a header read by screen readers alone unless `showHeader`, and the columns that leave on a phone. */
export function FramedTable({
  columns,
  showHeader = false,
  children,
  ...props
}: { columns: readonly FramedColumn[]; showHeader?: boolean } & ComponentProps<'table'>) {
  const phone = useIsMobile()
  const shown = columns.filter((column) => !(phone && column.leavesOnPhone))
  return (
    <div
      data-raised=""
      className="@container overflow-hidden rounded-object border border-transparent bg-raised p-xs shadow-1"
    >
      <Table
        {...props}
        className={cn('lg:table-fixed [--cell-x:var(--spacing-sm)]', props.className)}
      >
        <colgroup>
          {shown.map((column) => (
            <col key={column.name} className={column.width} />
          ))}
        </colgroup>
        <TableHeader className={showHeader ? undefined : 'sr-only'}>
          <TableRow>
            {shown.map((column) => (
              <TableHead key={column.name} className={cn(column.align && 'text-right')}>
                {column.name}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        {children}
      </Table>
    </div>
  )
}
