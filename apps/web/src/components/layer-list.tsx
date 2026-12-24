import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { createContext, useContext } from 'react'
import { cn } from '../platform/cn.ts'
import { i18n } from '../platform/i18n.ts'
import { useIsMobile } from '../platform/use-mobile.ts'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table.tsx'

export type LayerColumn<Row> = {
  id: string
  /** The column's name; with none in any column, the list has no header row. */
  header: ReactNode
  cell: (row: Row) => ReactNode
  /** A column a phone does not show; its subject says it under the name there. */
  leavesOnPhone?: boolean
  /** A class for `lg` and up. */
  width?: string
  align?: 'right'
  /** What this column says of a folder; with none, its cell in a folder's row is empty. */
  folder?: 'name' | 'count'
}

export type LayerFolder = {
  key: string
  /** The folder's plate: a folder icon, or the connector's logo in Bronze. */
  plate: ReactNode
  name: string
  count: number
  /** The page's path, and the values of its address that say which folder. */
  to: string
  search: Readonly<Record<string, string>>
}

export type LayerListProps<Row> = {
  /** The name of the table for a screen reader. */
  label: string
  rows: readonly Row[]
  columns: readonly LayerColumn<Row>[]
  rowKey: (row: Row) => string
  /** Undefined for a row that leads nowhere: its name shows, and is no link. */
  rowHref: (row: Row) => string | undefined
  /** The subject's own notice, in place of the rows, when there is no folder either. */
  empty: ReactNode
  /** Drawn before the rows. */
  folders?: readonly LayerFolder[]
}

/** A row is 48px, taller only when its words wrap. */
const CELL = 'h-12 whitespace-normal py-xs'

const RowHref = createContext<string | undefined>(undefined)

/** The name in a row of a `LayerList`, which opens that row's table when it has an address. */
export function RowLink(props: { className?: string; children: ReactNode }) {
  const href = useContext(RowHref)
  if (href === undefined) return <span className={props.className}>{props.children}</span>
  return (
    <Link to={href} className={cn('underline-offset-2 hover:underline', props.className)}>
      {props.children}
    </Link>
  )
}

/** What a folder's row says under one column. */
function folderCell(folder: LayerFolder, column: LayerColumn<never>): ReactNode {
  switch (column.folder) {
    case 'name':
      return (
        <Link
          to={folder.to}
          search={folder.search}
          className="flex w-fit min-w-0 items-center gap-md font-medium underline-offset-2 hover:underline"
        >
          <span className="grid size-6 shrink-0 place-items-center rounded-control bg-surface-3">
            {folder.plate}
          </span>
          <span className="wrap-anywhere">{folder.name}</span>
        </Link>
      )
    case 'count':
      return (
        <span className="text-text-2 tabular-nums">
          {i18n.t('copies:folderCount', { count: folder.count })}
        </span>
      )
    case undefined:
      return null
    default:
      return column.folder satisfies never
  }
}

/** One layer, or one folder of it: a framed table, folders first, whose rows open their folder or table. */
export function LayerList<Row>(props: LayerListProps<Row>) {
  const phone = useIsMobile()
  const folders = props.folders ?? []
  if (props.rows.length === 0 && folders.length === 0) return props.empty
  const columns = props.columns.filter((column) => !(phone && column.leavesOnPhone))
  return (
    <div
      data-slot="layer-list"
      className="overflow-hidden rounded-object border border-transparent bg-raised p-xs shadow-1"
    >
      <Table aria-label={props.label} className="lg:table-fixed">
        <colgroup>
          {columns.map((column) => (
            <col key={column.id} className={column.width} />
          ))}
        </colgroup>
        {columns.some((column) => column.header !== null) && (
          <TableHeader>
            <TableRow>
              {columns.map((column) => (
                <TableHead key={column.id} className={cn('h-9', column.align && 'text-right')}>
                  {column.header}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
        )}
        <TableBody>
          {folders.map((folder) => (
            <TableRow key={folder.key}>
              {columns.map((column) => (
                <TableCell key={column.id} className={cn(CELL, column.align && 'text-right')}>
                  {folderCell(folder, column)}
                </TableCell>
              ))}
            </TableRow>
          ))}
          {props.rows.map((row) => (
            <RowHref.Provider key={props.rowKey(row)} value={props.rowHref(row)}>
              <TableRow>
                {columns.map((column) => (
                  <TableCell key={column.id} className={cn(CELL, column.align && 'text-right')}>
                    {column.cell(row)}
                  </TableCell>
                ))}
              </TableRow>
            </RowHref.Provider>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
