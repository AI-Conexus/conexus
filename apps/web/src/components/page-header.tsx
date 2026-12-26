import type { ReactNode } from 'react'
import { cn } from '../platform/cn.ts'

export type PageHeaderProps = {
  title: ReactNode
  /** What the thing is, under the title: the caller draws its own lines. */
  description?: ReactNode
  actions?: ReactNode
  /**
   * Where the actions sit against the words: `start` at the title's top, the default under a
   * description that may run long; `center` on the middle of the words, for a short line under it.
   */
  align?: 'start' | 'center'
  /** A breadcrumb, drawn above the title. */
  path?: ReactNode
  /**
   * `page` is a page of the frame and `settings` one of Configurações, whose title is larger (V58).
   * `section` heads a part of a page, `hero` is the Início's greeting and `display` a step of the
   * first entry.
   */
  level?: 'page' | 'settings' | 'section' | 'hero' | 'display'
  /** A plate at the left of the title and what is under it, as a folder's. */
  lead?: ReactNode
  /** A small chip beside the title, on its line: what the thing is, as "Salva". */
  mark?: ReactNode
  /** A title that may be cut to one line: the whole text, kept for a hover. */
  fullTitle?: string
  /** Where the header sits in its page; never its type or colour. */
  className?: string
  /** The actions stay at the right of the words, which wrap beside them, however long they run. */
  beside?: true
}

function headingOf(level: NonNullable<PageHeaderProps['level']>) {
  switch (level) {
    case 'page':
      return { Heading: 'h1', size: 'text-title' } as const
    case 'settings':
      return { Heading: 'h1', size: 'text-display-narrow' } as const
    case 'section':
      return { Heading: 'h2', size: 'text-title' } as const
    case 'hero':
      return {
        Heading: 'h1',
        size: 'text-balance text-display max-md:text-display-narrow',
      } as const
    case 'display':
      return { Heading: 'h1', size: 'text-display' } as const
    default:
      return level satisfies never
  }
}

// The one header of a page: the path, the title with what it is under it, and the actions at the
// end. On a phone the actions go under the title.
export function PageHeader(props: PageHeaderProps) {
  const {
    title,
    description,
    actions,
    path,
    level = 'page',
    fullTitle,
    className,
    mark,
    lead,
  } = props
  const align = props.align ?? (description ? 'start' : 'center')
  const { Heading, size } = headingOf(level)
  const heading = (
    <Heading
      title={fullTitle}
      className={cn('font-display break-words', size, fullTitle !== undefined && 'truncate')}
    >
      {title}
    </Heading>
  )
  const text = (
    <>
      {mark === undefined ? (
        heading
      ) : (
        <div className="flex min-w-0 flex-wrap items-center gap-sm">
          {heading}
          {mark}
        </div>
      )}
      {description}
    </>
  )
  const words =
    lead === undefined ? (
      text
    ) : (
      <div className="flex min-w-0 items-center gap-md">
        {lead}
        <div className="flex min-w-0 flex-col gap-xs">{text}</div>
      </div>
    )
  return (
    <div data-slot="page-header" className={cn('flex min-w-0 flex-col gap-xs', className)}>
      {path}
      {actions ? (
        <div
          className={cn(
            'flex flex-col gap-md sm:flex-row sm:flex-wrap sm:justify-between',
            align === 'start' ? 'sm:items-start' : 'sm:items-center',
          )}
        >
          <div
            data-slot="page-header-words"
            className={cn('flex min-w-0 flex-col gap-xs', props.beside && 'sm:flex-1 sm:basis-0')}
          >
            {words}
          </div>
          {/* An action that decides for itself may draw nothing: the row then takes no room. */}
          <div
            data-slot="page-header-actions"
            className="flex flex-wrap items-center gap-md empty:hidden"
          >
            {actions}
          </div>
        </div>
      ) : (
        words
      )}
    </div>
  )
}
