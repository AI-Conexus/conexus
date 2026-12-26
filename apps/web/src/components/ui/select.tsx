import { Select as SelectPrimitive } from '@base-ui/react/select'
import { CheckIcon, ChevronDownIcon, ChevronUpIcon } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../../platform/cn.ts'

// Copied from shadcn's base-nova `select` (registry/base-nova/ui/select.tsx, read with `shadcn view`
// 4.21.5), keeping the parts a single-choice field uses. The popup takes a hairline instead of
// shadcn's shadow, since the brand has no shadow token (V3), and the menu's padding (V20). The padding sits
// on the list, which clips: an option's 4px of outline and offset (V28) needs that room inside it.
export const Select = SelectPrimitive.Root

export function SelectValue({ className, ...props }: SelectPrimitive.Value.Props) {
  return (
    <SelectPrimitive.Value
      data-slot="select-value"
      className={cn('flex flex-1 text-left', className)}
      {...props}
    />
  )
}

export function SelectTrigger({ className, children, ...props }: SelectPrimitive.Trigger.Props) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      className={cn(
        'flex h-control max-md:h-11 w-full min-w-0 items-center justify-between gap-sm rounded-control border border-transparent bg-raised dark:in-data-raised:bg-surface-4 px-md shadow-1 text-base md:text-body text-text whitespace-nowrap select-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger data-placeholder:text-text-2 *:data-[slot=select-value]:line-clamp-1 [&_svg]:pointer-events-none [&_svg]:shrink-0',
        className,
      )}
      {...props}
    >
      {children}
      {/* A child, not shadcn's `render`: Base UI would put its "▼" text inside a lucide icon. */}
      <SelectPrimitive.Icon>
        <ChevronDownIcon aria-hidden="true" className="size-4 text-text-2" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
}

export function SelectContent({
  className,
  children,
  side = 'bottom',
  sideOffset = 4,
  align = 'center',
  alignOffset = 0,
  alignItemWithTrigger = true,
  before,
  after,
  'aria-label': label,
  ...props
}: SelectPrimitive.Popup.Props &
  Pick<
    SelectPrimitive.Positioner.Props,
    'align' | 'alignOffset' | 'side' | 'sideOffset' | 'alignItemWithTrigger'
  > & {
    /** What the popup shows above the list, outside the listbox: the question it answers. */
    before?: ReactNode
    /** What the popup shows under the list, outside the listbox: a status, an alert, a row that is no option. */
    after?: ReactNode
  }) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Positioner
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
        alignItemWithTrigger={alignItemWithTrigger}
        className="isolate z-50 outline-none"
      >
        <SelectPrimitive.Popup
          data-slot="select-content"
          className={cn(
            // Over its trigger (`data-side="none"`) the popup is there at once (design V26).
            'popup-motion data-[side=none]:data-starting-style:scale-none data-[side=none]:data-starting-style:opacity-100 relative isolate max-h-(--available-height) w-(--anchor-width) overflow-x-hidden overflow-y-auto rounded-object border border-transparent bg-raised text-text shadow-float outline-none',
            className,
          )}
          {...props}
        >
          <SelectScrollUpButton />
          {before}
          <SelectPrimitive.List className="p-sm" aria-label={label}>
            {children}
          </SelectPrimitive.List>
          {after}
          <SelectScrollDownButton />
        </SelectPrimitive.Popup>
      </SelectPrimitive.Positioner>
    </SelectPrimitive.Portal>
  )
}

type SelectChoice = { value: string; label: string }

/** A field's name: its own `label`, or the field label that points at its `id`. */
export type FieldName = { label: string; id?: never } | { id: string; label?: never }

/** A single-choice field over a list of choices: its trigger, its menu and one item for each. */
export function ChoiceSelect(
  props: FieldName & {
    value: string
    items: SelectChoice[]
    onValueChange: (next: string | null) => void
    disabled?: boolean
    className?: string
    placeholder?: string
  },
) {
  const { label, items, className, placeholder, value, ...root } = props
  return (
    <Select items={items} value={value === '' ? null : value} {...root}>
      <SelectTrigger aria-label={label} className={className}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function SelectGroup(props: SelectPrimitive.Group.Props) {
  return <SelectPrimitive.Group data-slot="select-group" {...props} />
}

export function SelectLabel({ className, ...props }: SelectPrimitive.GroupLabel.Props) {
  return (
    <SelectPrimitive.GroupLabel
      data-slot="select-label"
      className={cn('px-sm pt-sm pb-xs text-eyebrow text-text-2', className)}
      {...props}
    />
  )
}

export function SelectItem({ className, children, ...props }: SelectPrimitive.Item.Props) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        'relative flex h-row pointer-coarse:h-11 w-full cursor-default items-center gap-sm rounded-control pr-8 pl-sm font-body text-label select-none data-highlighted:bg-surface-3 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg]:size-4',
        className,
      )}
      {...props}
    >
      <SelectPrimitive.ItemText className="flex flex-1 shrink-0 gap-sm whitespace-nowrap">
        {children}
      </SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator
        render={<span className="absolute right-2 flex size-4 items-center justify-center" />}
      >
        <CheckIcon aria-hidden="true" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  )
}

function SelectScrollUpButton({
  className,
  ...props
}: ComponentProps<typeof SelectPrimitive.ScrollUpArrow>) {
  return (
    <SelectPrimitive.ScrollUpArrow
      data-slot="select-scroll-up-button"
      className={cn(
        'top-0 z-10 flex w-full cursor-default items-center justify-center bg-raised py-xs',
        className,
      )}
      {...props}
    >
      <ChevronUpIcon aria-hidden="true" className="size-4" />
    </SelectPrimitive.ScrollUpArrow>
  )
}

function SelectScrollDownButton({
  className,
  ...props
}: ComponentProps<typeof SelectPrimitive.ScrollDownArrow>) {
  return (
    <SelectPrimitive.ScrollDownArrow
      data-slot="select-scroll-down-button"
      className={cn(
        'bottom-0 z-10 flex w-full cursor-default items-center justify-center bg-raised py-xs',
        className,
      )}
      {...props}
    >
      <ChevronDownIcon aria-hidden="true" className="size-4" />
    </SelectPrimitive.ScrollDownArrow>
  )
}
