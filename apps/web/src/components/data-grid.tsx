import { CalendarIcon, HashIcon, ToggleLeftIcon, TypeIcon } from 'lucide-react'
import type { KeyboardEvent, ReactNode } from 'react'
import { useRef, useState } from 'react'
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

/** One cell of the grid by its row and column, counted from 0. */
type Cell = { row: number; column: number }

const NUMBER = /número|numero|number|int|double|decimal|float|numeric/

function typeIcon(type: string | null) {
  const text = (type ?? '').toLowerCase()
  if (/data|date|time|hora|timestamp/.test(text)) return CalendarIcon
  if (NUMBER.test(text)) return HashIcon
  if (/bool|verdadeiro/.test(text)) return ToggleLeftIcon
  return TypeIcon
}

function isNumber(type: string | null, value: string | null): boolean {
  if (value === null) return false
  if (NUMBER.test((type ?? '').toLowerCase())) return true
  return value.trim() !== '' && Number.isFinite(Number(value))
}

/** A numeric column's value without the zeros its scale pads it with: the text is cut, never rounded. */
function shownValue(type: string | null, value: string | null): string | null {
  if (value === null || !NUMBER.test((type ?? '').toLowerCase())) return value
  return /^-?\d+\.\d*0$/.test(value) ? value.replace(/\.?0+$/, '') : value
}

/**
 * Where an arrow, Home or End moves the focus inside the grid, as the WAI-ARIA grid pattern's
 * keyboard table says; null for a key the grid leaves to the page.
 */
function nextCell(key: string, at: Cell, rows: number, columns: number): Cell | null {
  const moves: Record<string, Cell> = {
    ArrowUp: { row: Math.max(at.row - 1, 0), column: at.column },
    ArrowDown: { row: Math.min(at.row + 1, rows - 1), column: at.column },
    ArrowLeft: { row: at.row, column: Math.max(at.column - 1, 0) },
    ArrowRight: { row: at.row, column: Math.min(at.column + 1, columns - 1) },
    Home: { row: at.row, column: 0 },
    End: { row: at.row, column: columns - 1 },
  }
  return moves[key] ?? null
}

type GridProps = {
  label: string
  columns: readonly GridColumn[]
  rows: readonly (readonly (string | null)[])[]
  total: number | null
  /** What the foot says of the size in place of the count and the rows shown: a read that has its own words for it. */
  size?: string
  freshness: string
  written: string | null
  more: ReactNode
  onSelect: (selection: GridSelection) => void
}

function Head(props: { columns: readonly GridColumn[] }) {
  const { t } = useTranslation('common')
  return (
    <thead>
      <tr>
        <th
          scope="col"
          className="sticky top-0 left-0 z-20 h-control w-px border-line border-r bg-surface-3 px-sm text-right align-middle font-medium text-label text-text-2"
        >
          <span className="sr-only">{t('grid.row')}</span>
        </th>
        {props.columns.map((column) => {
          const Icon = typeIcon(column.type)
          return (
            <th
              key={column.name}
              scope="col"
              className="sticky top-0 z-10 h-control border-line border-r bg-surface-3 px-md text-left align-middle font-medium whitespace-nowrap text-label text-text-2"
            >
              <span className="flex items-center gap-xs" title={column.type ?? undefined}>
                <span className="font-mono">{column.name}</span>
                <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                {column.type !== null && <span className="sr-only">{column.type}</span>}
              </span>
            </th>
          )
        })}
      </tr>
    </thead>
  )
}

/** The grid's foot: how many rows and how many shown, how fresh, and the way to read more. */
function Foot(
  props: Pick<GridProps, 'total' | 'size' | 'rows' | 'freshness' | 'written' | 'more'>,
) {
  const { t } = useTranslation('common')
  const shown = props.rows.length
  const size =
    props.size === undefined
      ? [
          props.total === null
            ? null
            : t('grid.total', { count: props.total, total: count(props.total) }),
          shown === 0 ? null : t('grid.shown', { count: shown }),
        ].filter((part) => part !== null)
      : [props.size]
  const fresh = [
    props.freshness,
    props.written === null ? null : t('grid.written', { clock: props.written }),
  ].filter((part) => part !== null)
  return (
    <div
      data-slot="grid-foot"
      className="flex flex-wrap items-center justify-between gap-x-md gap-y-xs border-line border-t px-lg py-sm text-text-2 md:px-xl"
    >
      {size.length > 0 && <span>{size.join(SEPARATOR)}</span>}
      <span>{fresh.join(SEPARATOR)}</span>
      {props.more}
    </div>
  )
}

const SEPARATOR = ' · '

/**
 * The one Tab stop of the grid and the chosen cell: the arrows, Home and End move the stop, Enter
 * or Space chooses, and the stop stays inside the grid when a new read brings fewer rows or columns.
 */
function useGridFocus(rows: number, columns: number, onChoose: (at: Cell) => void) {
  const [chosen, setChosen] = useState<Cell | null>(null)
  const [focus, setFocus] = useState<Cell>({ row: 0, column: 0 })
  const table = useRef<HTMLTableElement>(null)
  const stop = { row: Math.min(focus.row, rows - 1), column: Math.min(focus.column, columns - 1) }
  function choose(at: Cell) {
    setChosen(at)
    setFocus(at)
    onChoose(at)
  }
  function move(event: KeyboardEvent, at: Cell) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      choose(at)
      return
    }
    const next = nextCell(event.key, at, rows, columns)
    if (next === null) return
    event.preventDefault()
    setFocus(next)
    table.current
      ?.querySelector<HTMLElement>(`[data-row="${next.row}"][data-column="${next.column}"]`)
      ?.focus()
  }
  return { chosen, stop, table, choose, move }
}

function GridRow(props: {
  at: number
  row: readonly (string | null)[]
  columns: readonly GridColumn[]
  focus: ReturnType<typeof useGridFocus>
}) {
  const { t } = useTranslation('common')
  const { at, focus } = props
  return (
    <tr className="[&:hover>*]:bg-surface-3 [&:nth-child(even):not(:hover)>td:not([aria-selected=true])]:bg-zebra">
      <th
        scope="row"
        className="sticky left-0 z-10 h-row-dense w-px border-line border-r bg-surface-3 px-sm text-right align-middle font-normal text-text-2 tabular-nums pointer-coarse:h-11"
      >
        {at + 1}
      </th>
      {props.columns.map((column, index) => {
        const value = props.row[index] ?? null
        const here = { row: at, column: index }
        const selected = focus.chosen?.row === at && focus.chosen.column === index
        return (
          <td
            key={column.name}
            // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: a cell of a data grid, as the WAI-ARIA APG "Data Grid" example marks it.
            role="gridcell"
            data-row={at}
            data-column={index}
            tabIndex={focus.stop.row === at && focus.stop.column === index ? 0 : -1}
            aria-selected={selected}
            className={cn(
              'h-row-dense cursor-pointer whitespace-nowrap border-line border-r px-md align-middle pointer-coarse:h-11',
              isNumber(column.type, value) && 'text-right tabular-nums',
              selected && 'bg-surface-3 ring-1 ring-accent ring-inset',
            )}
            onClick={() => focus.choose(here)}
            onKeyDown={(event) => focus.move(event, here)}
          >
            {value === null ? <span className="text-text-2 italic">{t('grid.null')}</span> : value}
          </td>
        )
      })}
    </tr>
  )
}

/**
 * The rows of a table as a grid: the header and the row number stay while the grid scrolls, a
 * number sits at the right, a missing value says so in italics, and choosing a cell tells the page.
 * The grid is one Tab stop; the arrows, Home and End move inside it and Enter or Space chooses
 * the cell, as the WAI-ARIA grid pattern does. It fills the column it is given edge to edge, its
 * foot at the bottom; on a phone, where the page scrolls, it is 32rem at most.
 */
export function DataGrid(props: GridProps) {
  const { t } = useTranslation('common')
  const rows = props.rows.map((row) =>
    row.map((value, at) => shownValue(props.columns[at]?.type ?? null, value)),
  )
  const focus = useGridFocus(rows.length, props.columns.length, (at) => {
    const column = props.columns[at.column]
    const row = rows[at.row]
    if (column === undefined || row === undefined) return
    props.onSelect({
      row: at.row + 1,
      column: column.name,
      value: row[at.column] ?? null,
      record: row,
      columns: props.columns.map((one) => one.name),
    })
  })
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-auto bg-raised max-md:max-h-128 md:min-h-64">
        <table
          ref={focus.table}
          // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: a data table the arrows move through, as the WAI-ARIA APG "Data Grid" example marks it.
          role="grid"
          aria-label={props.label}
          className="w-full caption-bottom text-body"
        >
          <Head columns={props.columns} />
          <tbody>
            {rows.map((row, at) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a row of a read has no identity.
              <GridRow key={at} at={at} row={row} columns={props.columns} focus={focus} />
            ))}
          </tbody>
        </table>
        {props.rows.length === 0 && <p className="px-md py-md text-text-2">{t('grid.empty')}</p>}
      </div>
      <Foot
        total={props.total}
        size={props.size}
        rows={props.rows}
        freshness={props.freshness}
        written={props.written}
        more={props.more}
      />
    </div>
  )
}
