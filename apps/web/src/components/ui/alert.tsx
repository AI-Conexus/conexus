import type { VariantProps } from 'class-variance-authority'
import { cva } from 'class-variance-authority'
import { TriangleAlertIcon } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../../platform/cn.ts'

// Adapted from shadcn's base-nova `alert`: one line of text, no box. Colour carries the tone and
// the words carry the meaning (design V35); the role is what makes a reader announce it (web W23).
const alertVariants = cva('font-body text-label', {
  variants: {
    tone: {
      danger: 'text-danger-text',
      // Inside an `AlertBox` on a list's ground: the box's icon carries the tone, the words are ink.
      boxed: 'text-text',
    },
  },
})

export function Alert({
  className,
  tone,
  ...props
}: Omit<ComponentProps<'p'>, 'role'> & Required<VariantProps<typeof alertVariants>>) {
  return (
    <p
      data-slot="alert"
      role="alert"
      className={cn(alertVariants({ tone }), className)}
      {...props}
    />
  )
}

/**
 * shadcn's own `alert` shape, a box with the alert icon, for what stopped a whole object (the
 * approved table page's failure): the sentence is still an `Alert` inside it, with its action.
 */
export function AlertBox(props: { children: ReactNode }) {
  return (
    <div
      data-slot="alert-box"
      className="flex flex-wrap items-center gap-x-md gap-y-sm rounded-control border border-danger/40 bg-danger/10 px-md py-sm"
    >
      <TriangleAlertIcon className="size-4 shrink-0 text-danger-text" aria-hidden="true" />
      {props.children}
    </div>
  )
}
