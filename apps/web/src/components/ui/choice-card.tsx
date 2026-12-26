import { Radio as RadioPrimitive } from '@base-ui/react/radio'
import { RadioGroup as RadioGroupPrimitive } from '@base-ui/react/radio-group'
import type { ReactNode } from 'react'
import { useId } from 'react'
import { cn } from '../../platform/cn.ts'

/** A few choices drawn as cards, one chosen: Base UI's radio group, so the arrows walk them. */
export function ChoiceGroup({ className, ...props }: RadioGroupPrimitive.Props) {
  return (
    <RadioGroupPrimitive
      data-slot="choice-group"
      className={cn('grid w-full gap-md sm:grid-cols-2', className)}
      {...props}
    />
  )
}

/** One choice: its name with the radio's disc, a picture of what it means, and one sentence. */
export function ChoiceCard(props: {
  value: string
  title: string
  description: string
  picture?: ReactNode
  disabled?: boolean
}) {
  const id = useId()
  return (
    <RadioPrimitive.Root
      data-slot="choice-card"
      value={props.value}
      disabled={props.disabled}
      nativeButton
      render={<button type="button" />}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-description`}
      className="group/choice flex flex-col gap-md rounded-object bg-raised p-md text-left shadow-1 transition-shadow duration-control hover:shadow-2 data-checked:ring-2 data-checked:ring-accent data-disabled:pointer-events-none data-disabled:opacity-50 dark:in-data-raised:bg-surface-4"
    >
      <span className="flex items-center justify-between gap-sm">
        <span id={`${id}-title`} className="font-medium">
          {props.title}
        </span>
        <span className="grid size-5 shrink-0 place-items-center rounded-pill bg-surface-4 shadow-ring group-data-checked/choice:lit">
          <RadioPrimitive.Indicator className="size-2 rounded-pill bg-current" />
        </span>
      </span>
      {props.picture}
      <span id={`${id}-description`} className="text-label text-text-2">
        {props.description}
      </span>
    </RadioPrimitive.Root>
  )
}
