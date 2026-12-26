import { Tabs as TabsPrimitive } from '@base-ui/react/tabs'
import type { ReactNode } from 'react'
import { cn } from '../../platform/cn.ts'

// Copied from coss ui's `tabs` (cosscom/ui@30e2d2b, MIT, `apps/ui/registry/default/ui/tabs.tsx`),
// painted with brand tokens: a rail whose thumb, Base UI's `Tabs.Indicator`, slides to the open
// tab; its underline variant is left out. `compact` lets a long rail scroll on a phone.
export function Tabs({
  className,
  compact = false,
  ...props
}: TabsPrimitive.Root.Props & { compact?: boolean }) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-compact={compact ? '' : undefined}
      className={cn('group/tabs flex flex-col gap-sm', className)}
      {...props}
    />
  )
}

export function TabsList({ className, children, ...props }: TabsPrimitive.List.Props) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn(
        'relative z-0 flex w-fit max-w-full items-center gap-0.5 rounded-object bg-surface-3 p-xs text-text-2 max-md:w-full group-data-[compact]/tabs:max-md:gap-0 group-data-[compact]/tabs:max-md:overflow-x-auto group-data-[compact]/tabs:max-md:px-0 group-data-[compact]/tabs:max-md:py-0.5 group-data-[compact]/tabs:max-md:[scrollbar-width:none]',
        className,
      )}
      {...props}
    >
      {children}
      <TabsPrimitive.Indicator
        data-slot="tabs-indicator"
        className="absolute top-0 left-0 -z-10 h-(--active-tab-height) w-(--active-tab-width) translate-x-(--active-tab-left) translate-y-(--active-tab-top) rounded-control bg-raised shadow-1 transition-all duration-move ease-enter motion-reduce:transition-none dark:bg-surface-4"
      />
    </TabsPrimitive.List>
  )
}

export function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(
        'inline-flex h-control-sm items-center justify-center gap-sm whitespace-nowrap rounded-control px-md text-label hover:text-text data-active:text-text disabled:pointer-events-none disabled:opacity-50 max-md:h-9 max-md:flex-1 max-md:px-sm group-data-[compact]/tabs:max-md:h-control group-data-[compact]/tabs:max-md:px-xs [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
        className,
      )}
      {...props}
    />
  )
}

export function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-content"
      className={cn('flex-1 text-body', className)}
      {...props}
    />
  )
}

/** How many a tab holds, after its name: quiet, in tabular figures. */
export function TabsCount({ children }: { children: ReactNode }) {
  return <span className="text-eyebrow text-text-2 tabular-nums">{children}</span>
}
