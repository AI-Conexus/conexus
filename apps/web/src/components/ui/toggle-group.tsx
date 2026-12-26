import { Toggle as TogglePrimitive } from '@base-ui/react/toggle'
import { ToggleGroup as ToggleGroupPrimitive } from '@base-ui/react/toggle-group'
import type { VariantProps } from 'class-variance-authority'
import { cva } from 'class-variance-authority'
import { cn } from '../../platform/cn.ts'
import { touchArea } from './button.tsx'

// Shaped after shadcn's base-nova `toggle-group`, painted with brand tokens: one pressed item at a
// time, laid out as a segmented control. On a phone the track is 44 px tall,
// its segments inset like the computer's.
export function ToggleGroup({
  className,
  variant = 'track',
  ...props
}: ToggleGroupPrimitive.Props & { variant?: 'track' | 'pills' }) {
  return (
    <ToggleGroupPrimitive
      data-slot="toggle-group"
      className={cn(
        'flex items-center',
        variant === 'track' && 'w-full gap-xs rounded-object bg-surface-3 p-xs',
        // The pills scroll in one line on a phone, so the filter never pushes the list down.
        variant === 'pills' &&
          'gap-sm max-md:overflow-x-auto max-md:px-xs max-md:py-xs md:flex-wrap',
        className,
      )}
      {...props}
    />
  )
}

const itemClasses = cva(
  'inline-flex items-center justify-center rounded-control text-label text-text-2 hover:text-text data-pressed:bg-raised data-pressed:text-text data-pressed:shadow-1 dark:data-pressed:bg-surface-4',
  {
    variants: {
      // `icon` is an item of one icon, 14px in a toolbar (design V34), as base-nova's `size`.
      size: {
        default: 'h-control-sm flex-1 px-md max-md:h-9 max-md:px-sm',
        // The chosen icon of a toggle keeps the gold one (design V57).
        icon: `${touchArea} size-8 data-pressed:text-accent-text [&_svg]:size-3.5 [&_svg]:shrink-0`,
        // A filter by type: each value a white pill on its own, the chosen one in ink, the count after.
        pill: `${touchArea} h-control shrink-0 gap-sm rounded-pill bg-raised px-md text-text shadow-1 hover:shadow-2 data-pressed:bg-ink data-pressed:text-on-ink data-pressed:shadow-none dark:data-pressed:bg-ink`,
      },
    },
    defaultVariants: { size: 'default' },
  },
)

export function ToggleGroupItem({
  className,
  size,
  ...props
}: TogglePrimitive.Props & VariantProps<typeof itemClasses>) {
  return (
    <TogglePrimitive
      data-slot="toggle-group-item"
      className={cn(itemClasses({ size }), className)}
      {...props}
    />
  )
}
