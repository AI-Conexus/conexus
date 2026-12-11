import type { LakeFolder } from '@conexus/hub-api'
import { Link, useRouter } from '@tanstack/react-router'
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
}

export type LayerFolder = {
  key: string
  /** The folder's plate: a folder icon, or the connector's logo in Bronze. */
  plate: ReactNode
  name: string
  count: number
  href: string
}

/** The part of a layer a list shows: its top, or one folder. */
export type LayerLevel = {
  /** Null at the top. */
  folder: LakeFolder | null
  /** The folders directly here. */
  folders: readonly LayerFolder[]
  /** The notice of an empty folder; the top has the layer's own. */
  emptyFolder: ReactNode
}

export type LayerListProps<Row> = {
  /** The name of the table for a screen reader. */
  label: string
  rows: readonly Row[]
  columns: readonly LayerColumn<Row>[]
  rowKey: (row: Row) => string
  rowHref: (row: Row) => string
  /** The subject's own notice, in place of the rows, when there is no folder either. */
  empty: ReactNode
  /** Drawn before the rows. */
  folders?: readonly LayerFolder[]
}

const RowHref = createContext<string | undefined>(undefined)

/** The name in a row of a `LayerList`, which opens that row's table. */
export function RowLink(props: { className?: string; children: ReactNode }) {
  const href = useContext(RowHref)
  return (
    <Link to={href} className={cn('underline-offset-2 hover:underline', props.className)}>
      {props.children}
    </Link>
  )
}

function FolderLink({ folder }: { folder: LayerFolder }) {
  const router = useRouter()
  // The folder is a value of the address, which `to` alone does not carry.
  const [path = '', query = ''] = folder.href.split('?')
  return (
    <span className="flex flex-wrap items-center justify-between gap-x-md gap-y-xs">
      <Link
        to={path}
        search={router.options.parseSearch(query)}
        className="flex min-w-0 items-center gap-sm font-medium underline-offset-2 hover:underline"
      >
        {folder.plate}
        <span className="wrap-anywhere">{folder.name}</span>
      </Link>
      <span className="text-text-2 tabular-nums">
        {i18n.t('copies:folderCount', { count: folder.count })}
      </span>
    </span>
  )
}

/** One layer, or one folder of it: a framed table, folders first, whose rows open their folder or table. */
export function LayerList<Row>(props: LayerListProps<Row>) {
  const phone = useIsMobile()
  const folders = props.folders ?? []
  if (props.rows.length === 0 && folders.length === 0) return props.empty
  const columns = props.columns.filter((column) => !(phone && column.leavesOnPhone))
  return (
    <div className="overflow-hidden rounded-object border border-transparent bg-raised shadow-1">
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
                <TableHead key={column.id} className={cn(column.align && 'text-right')}>
                  {column.header}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
        )}
        <TableBody>
          {folders.map((folder) => (
            <TableRow key={folder.key}>
              <TableCell colSpan={Math.max(columns.length, 1)} className="whitespace-normal">
                <FolderLink folder={folder} />
              </TableCell>
            </TableRow>
          ))}
          {props.rows.map((row) => (
            <RowHref.Provider key={props.rowKey(row)} value={props.rowHref(row)}>
              <TableRow>
                {columns.map((column) => (
                  <TableCell
                    key={column.id}
                    className={cn('whitespace-normal', column.align && 'text-right')}
                  >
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
