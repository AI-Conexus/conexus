import { Tabs as TabsPrimitive } from '@base-ui/react/tabs'
import type { ReactNode } from 'react'

/** One subject a system brings, such as Vendas, with what belongs to it. */
export type Subject = {
  id: string
  name: string
  icon?: ReactNode
  count: number
  content: ReactNode
}

/**
 * The subjects of a system on the left, the chosen one's content on the right: Base UI's vertical
 * tabs, so the arrows walk the subjects. On a phone the subjects are one row that scrolls.
 */
export function SubjectShelf(props: {
  label: string
  subjects: readonly Subject[]
  value: string
  onValueChange: (id: string) => void
}) {
  return (
    <TabsPrimitive.Root
      data-slot="subject-shelf"
      orientation="vertical"
      value={props.value}
      onValueChange={(value: string) => props.onValueChange(value)}
      className="flex w-full flex-col items-stretch gap-lg md:flex-row md:items-start"
    >
      <TabsPrimitive.List
        aria-label={props.label}
        className="flex gap-0.5 max-md:overflow-x-auto md:w-56 md:shrink-0 md:flex-col"
      >
        {props.subjects.map((subject) => (
          <TabsPrimitive.Tab
            key={subject.id}
            value={subject.id}
            className="flex h-row shrink-0 items-center gap-sm rounded-control px-sm text-label text-text-2 transition-colors duration-row hover:bg-surface-3 hover:text-text data-active:bg-surface-4 data-active:text-text max-md:h-11 max-md:bg-surface-3 [&_svg]:size-4 [&_svg]:shrink-0 data-active:[&_svg]:text-accent-text"
          >
            {subject.icon}
            {subject.name}
            <span className="ml-auto text-eyebrow tabular-nums">{subject.count}</span>
          </TabsPrimitive.Tab>
        ))}
      </TabsPrimitive.List>
      {props.subjects.map((subject) => (
        <TabsPrimitive.Panel key={subject.id} value={subject.id} className="min-w-0 flex-1">
          {subject.content}
        </TabsPrimitive.Panel>
      ))}
    </TabsPrimitive.Root>
  )
}
