import type { VariantProps } from 'class-variance-authority'
import { cva } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '../../platform/cn.ts'

// Copied from shadcn's base-nova `badge`. A state is a word in ink with a dot of its colour, never
// the colour alone (design V35).
const badgeVariants = cva(
  "inline-flex h-5 w-fit shrink-0 items-center gap-xs whitespace-nowrap rounded-pill bg-raised px-sm font-body text-label text-text shadow-1 before:size-1.5 before:rounded-pill before:content-['']",
  {
    variants: {
      tone: {
        neutral: 'text-text-2 before:hidden',
        // How many a tab holds. Six tabs leave no room for the chip at 390px: there it is text.
        count: 'text-text-2 before:hidden max-md:bg-transparent max-md:px-0 max-md:shadow-none',
        success: 'before:bg-success',
        warning: 'before:bg-warning',
        danger: 'before:bg-danger',
      },
    },
    defaultVariants: { tone: 'neutral' },
  },
)

export function Badge({
  className,
  tone,
  ...props
}: ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ tone }), className)} {...props} />
}
