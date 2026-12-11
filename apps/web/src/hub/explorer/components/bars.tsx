import { Bar, BarChart, XAxis, YAxis } from 'recharts'
import { ChartContainer, ChartTooltip } from '../../../components/ui/chart.tsx'
import { barsOf } from '../utils/chart-shape.ts'
import type { Rows } from './rows-table.tsx'

const ROW_HEIGHT = 32
const AXIS_HEIGHT = 40

/** One bar a row, lying down so a long name reads; a cell with no value draws no bar. */
export function Bars(props: { label: string; rows: Rows; at: { label: number; value: number } }) {
  const { rows, at } = props
  const data = barsOf(rows.rows, at)
  return (
    <figure
      aria-label={props.label}
      className="max-h-96 overflow-y-auto rounded-object bg-raised p-md shadow-1"
    >
      <ChartContainer
        config={{ value: { color: 'var(--color-accent-text)' } }}
        style={{ height: data.length * ROW_HEIGHT + AXIS_HEIGHT }}
      >
        <BarChart data={data} layout="vertical">
          <XAxis type="number" />
          <YAxis type="category" dataKey="label" width={112} interval={0} />
          <ChartTooltip />
          <Bar
            dataKey="value"
            name={rows.columns[at.value]?.name ?? ''}
            fill="var(--color-value)"
            isAnimationActive={false}
          />
        </BarChart>
      </ChartContainer>
    </figure>
  )
}
