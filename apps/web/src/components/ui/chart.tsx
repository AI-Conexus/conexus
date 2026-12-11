import type { ComponentProps } from 'react'
import { ResponsiveContainer, Tooltip } from 'recharts'
import { cn } from '../../platform/cn.ts'

// Copied from the app starter's shadcn `chart` (packages/app-authoring/starter), painted with brand
// tokens and cut to what the Hub draws. The colours go on the container's `style`: shadcn's
// `ChartStyle` writes a `<style>` element, which the Hub's policy blocks.

/** The colour of each series, which its marks read as `var(--color-<key>)`. */
type ChartConfig = Record<string, { color: string }>

export function ChartContainer({
  config,
  className,
  style,
  children,
  ...props
}: ComponentProps<'div'> & {
  config: ChartConfig
  children: ComponentProps<typeof ResponsiveContainer>['children']
}) {
  const colors = Object.fromEntries(
    Object.entries(config).map(([key, { color }]) => [`--color-${key}`, color]),
  )
  return (
    <div
      data-slot="chart"
      // biome-ignore lint/nursery/noInlineStyles: the series' colours are data, and React writes them through the CSSOM, which the policy allows.
      style={{ ...colors, ...style }}
      className={cn(
        'w-full text-label [&_.recharts-cartesian-axis-line]:stroke-line [&_.recharts-cartesian-axis-tick-line]:stroke-line [&_.recharts-cartesian-axis-tick_text]:fill-text-2 [&_.recharts-surface]:outline-hidden',
        className,
      )}
      {...props}
    >
      <ResponsiveContainer initialDimension={{ width: 320, height: 200 }}>
        {children}
      </ResponsiveContainer>
    </div>
  )
}

/** Recharts' tooltip on the brand's raised surface. */
export function ChartTooltip() {
  return (
    <Tooltip
      cursor={{ fill: 'var(--color-surface-3)' }}
      contentStyle={{
        background: 'var(--color-raised)',
        border: '1px solid var(--color-line)',
        borderRadius: 8,
        color: 'var(--color-text)',
      }}
      itemStyle={{ color: 'var(--color-text)' }}
    />
  )
}
