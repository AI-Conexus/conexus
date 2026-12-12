import { Autocomplete as AutocompletePrimitive } from '@base-ui/react/autocomplete'
import { cn } from '../../platform/cn.ts'

// Base UI's `Autocomplete` parts, painted with the brand as `combobox.tsx` paints shadcn's Base UI
// `combobox` (`apps/v4/registry/bases/base/ui/combobox.tsx`), part by part: most parts are
// `Combobox`'s own, re-exported. Only the inline list is kept, for the palette inside a dialog; the
// popup, the trigger and the clear button are left out. The highlighted item takes the row's
// hover fill (design V5).
export const Autocomplete = AutocompletePrimitive.Root
export const AutocompleteCollection = AutocompletePrimitive.Collection
/** Base UI's matching: `contains` compares through `Intl.Collator`, ignoring case and accents. */
export const useAutocompleteFilter = AutocompletePrimitive.useFilter

/** The field's line: an icon before the input, with a hairline under it. */
export function AutocompleteInputGroup({
  className,
  ...props
}: AutocompletePrimitive.InputGroup.Props) {
  return (
    <AutocompletePrimitive.InputGroup
      data-slot="autocomplete-input-group"
      className={cn(
        'flex items-center gap-md border-b border-line px-lg text-text-2 [&_svg]:size-4 [&_svg]:shrink-0',
        className,
      )}
      {...props}
    />
  )
}

export function AutocompleteInput({ className, ...props }: AutocompletePrimitive.Input.Props) {
  return (
    <AutocompletePrimitive.Input
      data-slot="autocomplete-input"
      className={cn(
        'h-12 w-full min-w-0 bg-transparent font-body text-base md:text-body text-text outline-none placeholder:text-text-2',
        className,
      )}
      {...props}
    />
  )
}

export function AutocompleteList({ className, ...props }: AutocompletePrimitive.List.Props) {
  return (
    <AutocompletePrimitive.List
      data-slot="autocomplete-list"
      className={cn('flex flex-col gap-sm', className)}
      {...props}
    />
  )
}

export function AutocompleteGroup(props: AutocompletePrimitive.Group.Props) {
  return <AutocompletePrimitive.Group data-slot="autocomplete-group" {...props} />
}

export function AutocompleteGroupLabel({
  className,
  ...props
}: AutocompletePrimitive.GroupLabel.Props) {
  return (
    <AutocompletePrimitive.GroupLabel
      data-slot="autocomplete-group-label"
      className={cn('flex min-h-row items-center px-sm text-eyebrow text-text-2', className)}
      {...props}
    />
  )
}

/** One entry, a list row: 32px on a pointer, 44px on touch (design V58). */
export function AutocompleteItem({ className, ...props }: AutocompletePrimitive.Item.Props) {
  return (
    <AutocompletePrimitive.Item
      data-slot="autocomplete-item"
      className={cn(
        'flex h-row w-full cursor-default items-center gap-md rounded-control px-sm text-label text-text select-none data-highlighted:bg-surface-3 pointer-coarse:h-11 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-text-2',
        className,
      )}
      {...props}
    />
  )
}

export function AutocompleteEmpty({ className, ...props }: AutocompletePrimitive.Empty.Props) {
  return (
    <AutocompletePrimitive.Empty
      data-slot="autocomplete-empty"
      className={cn('px-sm text-body text-text-2 not-empty:py-md', className)}
      {...props}
    />
  )
}
