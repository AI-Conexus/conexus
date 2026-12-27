import { ArrowLeftIcon } from 'lucide-react'
import type { ReactElement, ReactNode } from 'react'
import { cloneElement, Fragment } from 'react'
import { cn } from '../platform/cn.ts'
import { useIsMobile } from '../platform/use-mobile.ts'
import type { PageHeaderProps } from './page-header.tsx'
import { PageHeader } from './page-header.tsx'
import {
  Breadcrumb,
  BreadcrumbBack,
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from './ui/breadcrumb.tsx'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs.tsx'

// On a phone the steps keep their width and press area; only the page's own name is cut.
const ONE_LINE =
  'max-md:flex-1 max-md:[&_nav]:min-w-0 max-md:[&_nav]:flex-1 max-md:[&_ol]:flex-nowrap max-md:[&_li]:shrink-0 max-md:[&_li]:whitespace-nowrap max-md:[&_li:has(>[data-slot=breadcrumb-page])]:min-w-16 max-md:[&_li:has(>[data-slot=breadcrumb-page])]:shrink max-md:[&_li:has(>[data-slot=breadcrumb-page])]:flex-1 max-md:[&_[data-slot=breadcrumb-page]]:truncate'

/**
 * Where an object's page sits: a link for each step above it, then its own name, which a page
 * still loading does not have.
 */
export function ObjectPath(props: {
  links: readonly ReactElement[]
  here?: string | undefined
  /** Where the path shares its line: a phone keeps the first step and gathers the rest under "…". */
  oneLine?: true
}) {
  const above = props.links.at(-1)
  // A long path: three steps or more above the page.
  const phone = useIsMobile()
  const gathered = phone && props.oneLine === true && props.links.length > 2
  return (
    <div className={cn('flex min-w-0 items-center gap-sm', props.oneLine && ONE_LINE)}>
      {above !== undefined && (
        // The same address as the last step, so it takes no words of its own from the link, and it
        // stands outside the path, which lists each step once.
        <BreadcrumbBack
          render={cloneElement(
            above,
            undefined,
            <ArrowLeftIcon aria-hidden="true" className="size-4" />,
          )}
        />
      )}
      <Breadcrumb>
        <BreadcrumbList>
          {props.links.map((link, at) =>
            gathered && at > 0 ? (
              at === 1 && (
                <Fragment key="gathered">
                  <BreadcrumbSeparator />
                  <BreadcrumbItem>
                    <BreadcrumbEllipsis links={props.links.slice(1)} />
                  </BreadcrumbItem>
                </Fragment>
              )
            ) : (
              <Fragment key={link.key}>
                {at > 0 && <BreadcrumbSeparator />}
                <BreadcrumbItem>
                  <BreadcrumbLink render={link} />
                </BreadcrumbItem>
              </Fragment>
            ),
          )}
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
    </div>
  )
}

/** The measure of a page, centred in the sheet. */
const PAGE = 'mx-auto flex w-full max-w-page flex-col gap-xl'
/** The extra side margin that brings a page of Dados to the 32px of its captures. */
const PAGE_INSET = 'md:px-sm'

/**
 * The column of an object's page under its path; alone, it holds what stands in for the object.
 * `filled` gives it the padding and the scroll of a page whose sheet is edge to edge.
 */
export function ObjectColumn(props: { path: ReactNode; children: ReactNode; filled?: true }) {
  const column = (
    <div className={PAGE}>
      {props.path}
      {props.children}
    </div>
  )
  if (!props.filled) return column
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-lg py-xl md:p-xl">{column}</div>
  )
}

/** A page that lists things: the path, the header with its actions, the list and what closes it. */
export function ListPage(props: {
  path?: ReactNode
  header: PageHeaderProps
  /** Its blocks stand closer, as a layer's notes and list do. */
  close?: true
  children: ReactNode
}) {
  return (
    <div className={cn(PAGE, PAGE_INSET, props.close && 'gap-lg')}>
      {props.path}
      <PageHeader {...props.header} />
      {props.children}
    </div>
  )
}

/** A page that sums up a place: the header and its blocks. */
export function OverviewPage(props: { header: PageHeaderProps; children: ReactNode }) {
  return (
    <div className={cn(PAGE, PAGE_INSET)}>
      <PageHeader {...props.header} />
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
      <div className="relative z-10 overflow-x-auto max-md:-mx-lg max-md:-my-1">
        <TabsList>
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

/** What makes an object's page fill its sheet: the tab drawn to the edges, and what docks beside. */
type ObjectFill<Tab extends string> = {
  tab: Tab
  side: ReactNode
  notice?: ReactNode
  /** Stands on the strip's line, at its far end; under it where the line is too narrow. */
  aside?: ReactNode
}

/**
 * The page of one object that fills the sheet edge to edge, as the approved table page does: the
 * path, the header and the tab strip in the page's padding; under them the open tab, as tall as the
 * window leaves, with `side` docked at its right and `aside` on the strip's line. The `fill.tab` draws to the edges (a grid); every
 * other tab keeps the padding. `notice` stands under the strip on every tab, in the padding. On a
 * phone the whole page scrolls.
 */
function FilledPage<Tab extends string>(props: ObjectPageProps<Tab> & { fill: ObjectFill<Tab> }) {
  const { fill } = props
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex flex-col gap-md px-lg pt-lg md:px-xl">
        {props.path}
        <PageHeader {...props.header} />
      </div>
      <Tabs
        compact
        value={props.tab}
        onValueChange={(value: Tab) => props.onTab(value)}
        className="mt-md flex min-h-0 flex-1 flex-col gap-0"
      >
        {/* On a phone the strip runs edge to edge, as an object page's does inside its padding. */}
        <div className="flex flex-wrap items-center justify-between gap-x-lg md:mx-xl">
          <div className="relative z-10 min-w-0 overflow-x-auto max-md:-my-1 max-md:w-full">
            <TabsList>
              {props.tabs.map((one) => (
                <TabsTrigger key={one.id} value={one.id}>
                  {one.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          {fill.aside != null && (
            <div className="empty:hidden max-md:px-lg max-md:pt-sm">{fill.aside}</div>
          )}
        </div>
        {fill.notice != null && <div className="px-lg pt-md md:px-xl">{fill.notice}</div>}
        <div className="flex min-h-0 flex-1">
          {props.tabs.map((one) => (
            <TabsContent
              key={one.id}
              value={one.id}
              className={cn(
                'min-w-0 flex-1 flex-col data-hidden:hidden',
                one.id === fill.tab
                  ? 'flex min-h-0 pt-sm'
                  : 'flex overflow-y-auto px-lg pt-xl pb-lg md:px-2xl',
              )}
            >
              {one.content}
            </TabsContent>
          ))}
          {fill.side}
        </div>
      </Tabs>
    </div>
  )
}

/** The page of one object: its path, its header and its tabs; with `fill`, edge to edge. */
export function ObjectPage<Tab extends string>(
  props: ObjectPageProps<Tab> & { fill?: ObjectFill<Tab> },
) {
  const { fill } = props
  if (fill !== undefined) return <FilledPage {...props} fill={fill} />
  return (
    <ObjectColumn path={props.path}>
      <PageHeader {...props.header} />
      <ObjectTabs tabs={props.tabs} tab={props.tab} onTab={props.onTab} />
    </ObjectColumn>
  )
}
