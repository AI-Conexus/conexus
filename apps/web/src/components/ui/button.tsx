import { Button as ButtonPrimitive } from '@base-ui/react/button'
import type { VariantProps } from 'class-variance-authority'
import { cva } from 'class-variance-authority'
import { cn } from '../../platform/cn.ts'

// Copied from shadcn's base-nova `button`, painted with the brand's button rows (design V5, V19):
// the primary one is the lit ipê, and a white one takes its edge from a shadow.
// Where a finger points, the press reaches 44 px around the visible control (Apple's 44 pt hit target,
// WCAG 2.5.5) without drawing it bigger.
export const touchArea =
  'relative pointer-coarse:after:absolute pointer-coarse:after:top-1/2 pointer-coarse:after:left-1/2 pointer-coarse:after:h-full pointer-coarse:after:min-h-11 pointer-coarse:after:w-full pointer-coarse:after:min-w-11 pointer-coarse:after:-translate-1/2'

// Disabled is painted twice on purpose: a button inside a disabled fieldset gets no `data-disabled`,
// and one that keeps its focus gets no `disabled` attribute.
const buttonClasses = cva(
  `${touchArea} inline-flex shrink-0 items-center justify-center gap-sm whitespace-nowrap rounded-control border border-transparent font-body text-label select-none button-motion active:scale-96 disabled:pointer-events-none disabled:opacity-50 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0`,
  {
    variants: {
      variant: {
        primary:
          'lit hover:lit-bright disabled:bg-none disabled:bg-surface-4 disabled:text-text-2 disabled:opacity-100 disabled:shadow-none data-disabled:bg-none data-disabled:bg-surface-4 data-disabled:text-text-2 data-disabled:opacity-100 data-disabled:shadow-none',
        default: 'bg-raised text-text shadow-1 hover:shadow-2 dark:in-data-raised:bg-surface-4',
        ghost: 'bg-transparent text-text-2 hover:bg-surface-3 hover:text-text',
        // A destructive action: neutral on the page, full danger only at its confirmation (V55).
        danger:
          'bg-raised text-danger-text shadow-1 hover:shadow-2 dark:in-data-raised:bg-surface-4',
        'danger-confirm': 'bg-danger text-on-ink',
      },
      size: {
        // shadcn base-nova's heights. Icons follow their neighbour: 16px beside a label, 14px in a
        // toolbar (design V34). `sm` is a row's own action.
        default: 'h-control px-3 [&_svg]:size-4',
        sm: 'h-control-sm px-2.5 [&_svg]:size-3.5',
        icon: 'size-control [&_svg]:size-3.5',
        'icon-sm': 'size-control-sm [&_svg]:size-3.5',
      },
      // A link that is a labelled button from `md` and the quiet icon button (`ghost`, `icon`) under it.
      phoneIcon: {
        true: 'max-md:size-control max-md:bg-transparent max-md:px-0 max-md:text-text-2 max-md:shadow-none max-md:hover:bg-surface-3 max-md:hover:text-text max-md:hover:shadow-none max-md:[&_svg]:size-3.5',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

// No link is underlined (the founder, 2026-12-25). A link that stands alone is a ghost button.
/** A value or a name that opens something: its own weight and ink, the fill of a row under the pointer. */
export const quietLink = 'rounded-control hover:bg-surface-3 hover:text-text'
/** A link inside a sentence, told from the words around it by ink at weight 500. */
export const textLink = `${quietLink} font-medium text-text`
/** A name that opens another page: a quiet link with a small "›" after it. */
export const nameLink = `${quietLink} page-mark`

/** A button's classes, merged, also for a link drawn as a button, which no `cn` reaches. */
export function buttonVariants(props?: VariantProps<typeof buttonClasses>): string {
  return cn(buttonClasses(props))
}

export function Button({
  className,
  variant,
  size,
  phoneIcon,
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonClasses>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, phoneIcon }), className)}
      {...props}
    />
  )
}
