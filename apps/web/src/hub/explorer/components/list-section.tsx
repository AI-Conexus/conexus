import { ChevronRightIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../components/ui/collapsible.tsx'

/** One group of the Explorer's left column, open until the person closes it. */
export function ListSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Collapsible defaultOpen className="flex flex-col gap-xs">
      <CollapsibleTrigger className="group flex items-center gap-xs font-medium">
        <ChevronRightIcon aria-hidden="true" className="size-4 group-data-panel-open:rotate-90" />
        {title}
      </CollapsibleTrigger>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  )
}
