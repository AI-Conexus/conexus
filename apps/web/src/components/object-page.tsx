import type { ReactElement, ReactNode } from 'react'
import { Fragment } from 'react'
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

/** The page of one object: its path, its header and its tabs. */
export function ObjectPage<Tab extends string>(props: ObjectPageProps<Tab>) {
  return (
    <ObjectColumn path={props.path}>
      <PageHeader {...props.header} />
      <ObjectTabs tabs={props.tabs} tab={props.tab} onTab={props.onTab} />
    </ObjectColumn>
  )
}
