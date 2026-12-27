import type { LakeLayer } from '@conexus/contracts'
import { useRouterState } from '@tanstack/react-router'
import type { ReactElement, ReactNode } from 'react'
import { useState } from 'react'
import { Collapsible, CollapsibleContent } from '../../../components/ui/collapsible.tsx'
import { SidebarMenuArrow } from '../../../components/ui/sidebar-tree.tsx'
import { DataSearch } from '../../../platform/data-search.ts'
import { folderOf } from '../../../platform/lake-folders.ts'
import type { TreeTable } from '../hooks/use-tree-layers.ts'

// What the catalog tree's items share: where the open page sits, and the arrow that opens a branch.

/** Where the open page sits in a layer: on it at all, and in which of its folders. */
export function useWhere(layer: LakeLayer, tables: readonly TreeTable[]) {
  const { pathname, search } = useRouterState({
    select: (state) => ({
      pathname: state.location.pathname,
      search: DataSearch.parse(state.location.search),
    }),
    structuralSharing: false,
  })
  const open = tables.find((table) => table.href === pathname)
  if (open !== undefined) return { here: true, current: folderOf(open.name) }
  const here = search.layer === layer
  return { here, current: here ? (search.folder ?? null) : null }
}

/** An item whose arrow opens its branch: open while the page is in it, and when a page comes into it. */
function useOpen(onPath: boolean) {
  const [open, setOpen] = useState(onPath)
  const [wasOnPath, setWasOnPath] = useState(onPath)
  if (onPath !== wasOnPath) {
    setWasOnPath(onPath)
    if (onPath) setOpen(true)
  }
  return [open, setOpen] as const
}

/** An item of the tree: with a branch, the arrow before its link opens and closes it. */
export function Branching(props: {
  label: string
  onPath: boolean
  /** The item's line, given what opens and closes the branch. */
  item: (toggle: () => void) => ReactNode
  branch: ReactNode
  render: ReactElement
}) {
  const [open, setOpen] = useOpen(props.onPath)
  if (props.branch === null) return <>{props.item(() => undefined)}</>
  return (
    <Collapsible open={open} onOpenChange={setOpen} render={props.render}>
      <SidebarMenuArrow label={props.label} open={open} />
      {props.item(() => setOpen(!open))}
      <CollapsibleContent>{props.branch}</CollapsibleContent>
    </Collapsible>
  )
}
