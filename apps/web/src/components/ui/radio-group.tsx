import { Radio as RadioPrimitive } from '@base-ui/react/radio'
import { RadioGroup as RadioGroupPrimitive } from '@base-ui/react/radio-group'
import { cn } from '../../platform/cn.ts'
import { touchArea } from './button.tsx'

// Copied from shadcn's base-nova `radio-group`, in the checkbox's dress: the lit ipê when on
// (design V5), a grey disc with a ring when off. A real button, so a `<label htmlFor>` names it.
export function RadioGroup({ className, ...props }: RadioGroupPrimitive.Props) {
  return (
    <RadioGroupPrimitive
      data-slot="radio-group"
      className={cn('flex w-full flex-col', className)}
      {...props}
    />
  )
}

export function RadioGroupItem({ className, ...props }: RadioPrimitive.Root.Props) {
  return (
    <RadioPrimitive.Root
      data-slot="radio-group-item"
      nativeButton
      render={<button type="button" />}
      aria-disabled={props.disabled || undefined}
      className={cn(
        `peer ${touchArea} inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-4 shadow-ring transition-colors duration-state ease-spring-state data-checked:lit data-disabled:cursor-not-allowed data-disabled:opacity-50`,
        className,
      )}
      {...props}
    >
      <RadioPrimitive.Indicator
        data-slot="radio-group-indicator"
        className="size-2 rounded-full bg-current"
      />
    </RadioPrimitive.Root>
  )
}
