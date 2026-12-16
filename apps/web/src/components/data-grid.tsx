import { CalendarIcon, HashIcon, ToggleLeftIcon, TypeIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../platform/cn.ts'
import { count } from '../platform/dates.ts'

type GridColumn = {
  name: string
  type: string | null
}

export type GridSelection = {
  row: number
  column: string
  value: string | null
  record: readonly (string | null)[]
  columns: readonly string[]
}

function typeIcon(type: string | null) {
  const text = (type ?? '').toLowerCase()
  if (/data|date|time|hora|timestamp/.test(text)) return CalendarIcon
  if (/número|numero|number|int|double|decimal|float|numeric/.test(text)) return HashIcon
  if (/bool|verdadeiro/.test(text)) return ToggleLeftIcon
  return TypeIcon
}

function isNumber(type: string | null, value: string | null): boolean {
  if (value === null) return false
  const text = (type ?? '').toLowerCase()
  if (/número|numero|number|int|double|decimal|float|numeric/.test(text)) return true
  return value.trim() !== '' && Number.isFinite(Number(value))
}

type GridProps = {
  label: string
  columns: readonly GridColumn[]
  rows: readonly (readonly (string | null)[])[]
  total: number | null
  freshness: string
  written: string | null
  more: ReactNode
  onSelect: (selection: GridSelection) => void
}

function Head(props: { columns: readonly GridColumn[] }) {
  const { t } = useTranslation('copies')
  return (
    <thead>
      <tr className="border-line border-b">
        <th
          scope="col"
          className="sticky top-0 left-0 z-20 h-10 bg-raised px-md text-left align-middle font-medium text-label text-text-2"
        >
          <span className="sr-only">{t('table.tabs.rows')}</span>
        </th>
        {props.columns.map((column) => {
          const Icon = typeIcon(column.type)
          return (
            <th
              key={column.name}
              scope="col"
              className="sticky top-0 z-10 h-10 bg-raised px-md text-left align-middle font-medium whitespace-nowrap text-label text-text-2"
            >
              <span className="flex items-center gap-xs">
                <Icon aria-hidden="true" className="size-3.5" />
                <span className="font-mono">{column.name}</span>
                {column.type !== null && <span className="font-normal">{column.type}</span>}
              </span>
            </th>
          )
        })}
      </tr>
    </thead>
  )
}

function Row(props: {
  at: number
  row: readonly (string | null)[]
  columns: readonly GridColumn[]
  chosen: number | null
  onChoose: (column: number) => void
}) {
  const { t } = useTranslation('copies')
  return (
    <tr className="border-line border-b transition-colors hover:bg-surface-3/50">
      <th
        scope="row"
        className="sticky left-0 z-10 bg-raised px-md py-md text-left align-middle font-normal text-text-2 tabular-nums"
      >
        {props.at + 1}
      </th>
      {props.columns.map((column, index) => {
        const value = props.row[index] ?? null
        const selected = props.chosen === index
        return (
          <td key={column.name} className={cn('whitespace-nowrap', selected && 'bg-surface-3')}>
            <button
              type="button"
              aria-label={`${props.at + 1} ${column.name}`}
              aria-pressed={selected}
              className={cn(
                'w-full cursor-pointer px-md py-md text-left align-middle',
                isNumber(column.type, value) && 'text-right tabular-nums',
              )}
              onClick={() => props.onChoose(index)}
            >
              {value === null ? (
                <span className="text-text-2 italic">{t('table.null')}</span>
              ) : (
                value
              )}
            </button>
          </td>
        )
      })}
    </tr>
  )
}

/**
 * The rows of a table as a grid: the header and the row number stay while the grid scrolls, a
 * number sits at the right, a missing value says so in italics, and choosing a cell tells the page.
 */
export function DataGrid(props: GridProps) {
  const { t } = useTranslation('copies')
  const [chosen, setChosen] = useState<{ row: number; column: number } | null>(null)
  const foot = t('table.foot', {
    total: props.total === null ? props.rows.length : count(props.total),
    shown: props.rows.length,
    freshness: props.freshness,
  })
  return (
    <div className="flex min-w-0 flex-col gap-sm">
      <div className="max-h-[32rem] overflow-auto rounded-object border border-transparent bg-raised shadow-1">
        <table aria-label={props.label} className="w-full caption-bottom text-body">
          <Head columns={props.columns} />
          <tbody>
            {props.rows.map((row, at) => (
              <Row
                // biome-ignore lint/suspicious/noArrayIndexKey: a row of a read has no identity.
                key={at}
                at={at}
                row={row}
                columns={props.columns}
                chosen={chosen?.row === at ? chosen.column : null}
                onChoose={(index) => {
                  setChosen({ row: at, column: index })
                  const column = props.columns[index]
                  if (column === undefined) return
                  props.onSelect({
                    row: at + 1,
                    column: column.name,
                    value: row[index] ?? null,
                    record: row,
                    columns: props.columns.map((one) => one.name),
                  })
                }}
              />
            ))}
          </tbody>
        </table>
        {props.rows.length === 0 && (
          <p className="px-md py-md text-text-2">{t('table.emptyRows')}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-md gap-y-xs text-text-2">
        <span>
          {foot}
          {props.written !== null && t('table.footWritten', { clock: props.written })}
        </span>
        {props.more}
      </div>
    </div>
  )
}
