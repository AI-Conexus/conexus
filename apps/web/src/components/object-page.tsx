import type { ReactElement, ReactNode } from 'react'
import { Fragment } from 'react'
import { cn } from '../platform/cn.ts'
import type { PageHeaderProps } from './page-header.tsx'
import { PageHeader } from './page-header.tsx'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from './ui/breadcrumb.tsx'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs.tsx'

/**
 * Where an object's page sits: a link for each step above it, then its own name, which a page
 * still loading does not have.
 */
export function ObjectPath(props: { links: readonly ReactElement[]; here?: string | undefined }) {
  return (
    <Breadcrumb>
      <BreadcrumbList>
        {props.links.map((link, at) => (
          <Fragment key={link.key}>
            {at > 0 && <BreadcrumbSeparator />}
            <BreadcrumbItem>
              <BreadcrumbLink render={link} />
            </BreadcrumbItem>
          </Fragment>
        ))}
        {props.here !== undefined && (
          <>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>{props.here}</BreadcrumbPage>
            </BreadcrumbItem>
          </>
        )}
      </BreadcrumbList>
    </Breadcrumb>
  )
}

/** The column of an object's page under its path; alone, it holds what stands in for the object. */
export function ObjectColumn(props: { path: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-xl">
      {props.path}
      {props.children}
    </div>
  )
}

type ObjectTab<Tab extends string> = { id: Tab; label: ReactNode; content: ReactNode }

export type ObjectPageProps<Tab extends string> = {
  path: ReactNode
  header: PageHeaderProps
  tabs: readonly ObjectTab<Tab>[]
  /** The open tab, a value of the address (web W18). */
  tab: Tab
  onTab: (id: Tab) => void
}

/** The tabs of an object's page, the open one a value of the address (web W18). */
export function ObjectTabs<Tab extends string>(
  props: Pick<ObjectPageProps<Tab>, 'tabs' | 'tab' | 'onTab'>,
) {
  return (
    <Tabs compact value={props.tab} onValueChange={(value: Tab) => props.onTab(value)}>
      {/* On a phone the strip takes the page's side padding: six tabs, one with a count, need it at 390px. */}
      <div className="overflow-x-auto max-md:-mx-lg">
        <TabsList className="min-w-full border-b border-line">
          {props.tabs.map((one) => (
            <TabsTrigger key={one.id} value={one.id}>
              {one.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {props.tabs.map((one) => (
        <TabsContent key={one.id} value={one.id} className="mt-md">
          {one.content}
        </TabsContent>
      ))}
    </Tabs>
  )
}

/** What stands in for an object on a page of the edge-to-edge frame: the frame's padding and scroll. */
export function FilledColumn(props: { path: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-lg py-xl md:p-xl">
      <ObjectColumn path={props.path}>{props.children}</ObjectColumn>
    </div>
  )
}

/**
 * The page of one object that fills the sheet edge to edge, as the approved table page does: the
 * path, the header and the tab strip in the page's padding; under them the open tab, as tall as the
 * window leaves, with `side` docked at its right. The `fill` tab draws to the edges (a grid); every
 * other tab keeps the padding. `notice` stands under the strip on every tab, in the padding. On a
 * phone the whole page scrolls.
 */
export function FilledObjectPage<Tab extends string>(
  props: ObjectPageProps<Tab> & { fill: Tab; side: ReactNode; notice?: ReactNode },
) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex flex-col gap-xl px-lg pt-xl md:px-xl">
        {props.path}
        <PageHeader {...props.header} />
      </div>
      <Tabs
        compact
        value={props.tab}
        onValueChange={(value: Tab) => props.onTab(value)}
        className="mt-md flex min-h-0 flex-1 flex-col"
      >
        {/* On a phone the strip runs edge to edge, as an object page's does inside its padding. */}
        <div className="overflow-x-auto md:mx-xl">
          <TabsList className="min-w-full border-line border-b">
            {props.tabs.map((one) => (
              <TabsTrigger key={one.id} value={one.id}>
                {one.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {props.notice != null && <div className="px-lg pt-lg md:px-xl">{props.notice}</div>}
        <div className="flex min-h-0 flex-1">
          {props.tabs.map((one) => (
            <TabsContent
              key={one.id}
              value={one.id}
              className={cn(
                'min-w-0 flex-1 flex-col data-hidden:hidden',
                one.id === props.fill
                  ? 'flex min-h-0'
                  : 'flex overflow-y-auto px-lg py-lg md:px-xl',
              )}
            >
              {one.content}
            </TabsContent>
          ))}
          {props.side}
        </div>
      </Tabs>
    </div>
  )
}

/** The page of one object: its path, its header and its tabs. */
export function ObjectPage<Tab extends string>(props: ObjectPageProps<Tab>) {
  return (
    <ObjectColumn path={props.path}>
      <PageHeader {...props.header} />
      <ObjectTabs tabs={props.tabs} tab={props.tab} onTab={props.onTab} />
    </ObjectColumn>
  )
}
