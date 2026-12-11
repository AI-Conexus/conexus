import type { ReadAnswer } from '@conexus/hub-api'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../components/ui/table.tsx'

export type Rows = Extract<ReadAnswer, { kind: 'ROWS' }>

/** The rows as the lake sent them; a cell with no value is empty. */
export function RowsTable({ label, rows: answer }: { label: string; rows: Rows }) {
  return (
    <div className="max-h-96 overflow-y-auto rounded-object border border-transparent bg-raised shadow-1">
      <Table aria-label={label}>
        <TableHeader>
          <TableRow>
            {answer.columns.map((column, at) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a query may name two columns alike.
              <TableHead key={at} className="font-mono">
                {column.name}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {answer.rows.map((row, at) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a row of a read has no identity.
            <TableRow key={at}>
              {row.map((cell, column) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a cell is its column's position.
                <TableCell key={column} className="tabular-nums">
                  {cell}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
