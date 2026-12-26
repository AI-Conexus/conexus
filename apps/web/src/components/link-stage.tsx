import type { ReactNode } from 'react'
import { ConexusMark } from '../brand/mark.tsx'
import { cn } from '../platform/cn.ts'

/**
 * The cable between a system and Conexus, the second movement with an author (DESIGN.md "Motion"):
 * apart and grey before it is linked, seated with a light running along it while the Hub tests it,
 * seated in ipê when linked, apart and red when the login was refused, faded when not on offer. It
 * decides nothing: the caller reads the connection's state, and words it beside the stage.
 */
export type LinkState = 'idle' | 'testing' | 'linked' | 'broken' | 'off'

const CABLE: Record<LinkState, string> = {
  idle: 'text-line-strong',
  testing: 'text-line-strong',
  linked: 'text-layer-rim',
  broken: 'text-danger',
  off: 'text-line-strong',
}

const PLUG: Record<LinkState, string> = {
  idle: '',
  testing: 'translate-x-3',
  linked: 'translate-x-3',
  broken: '-translate-x-2',
  off: '',
}

const WIRE = 'M-30 16C8 16 12 23 38 22S64 16 86 16'

export function LinkStage(props: {
  /** The system's own mark, drawn on the light plate a provider's logo sits on. */
  system: ReactNode
  state: LinkState
  /** What a screen reader hears: the system and whether it is linked. */
  label: string
  size?: 'default' | 'small'
}) {
  const small = props.size === 'small'
  const plate = cn(
    'relative z-10 grid shrink-0 place-items-center shadow-1',
    small ? 'size-11 rounded-object [&_img]:size-6' : 'size-16 rounded-card [&_img]:size-9',
  )
  return (
    <div
      data-slot="link-stage"
      data-state={props.state}
      role="img"
      aria-label={props.label}
      className={cn(
        'flex min-w-0 max-w-full items-center justify-center',
        props.state === 'off' && 'opacity-50',
      )}
    >
      <span className={cn(plate, 'bg-logo-plate')}>{props.system}</span>
      <svg
        aria-hidden="true"
        viewBox="0 0 132 32"
        className={cn(
          '-mx-0.5 min-w-0 shrink overflow-visible fill-none stroke-current transition-colors duration-control',
          small ? 'h-4.5 w-18' : 'h-8 w-33',
          CABLE[props.state],
        )}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M134 6h-10a5 5 0 0 0-5 5v10a5 5 0 0 0 5 5h10" />
        <g
          data-slot="link-plug"
          className={cn(
            'transition-transform duration-state ease-spring-state motion-reduce:transition-none',
            PLUG[props.state],
          )}
        >
          <path d={WIRE} />
          {props.state === 'testing' && <path d={WIRE} className="cable-light stroke-accent" />}
          <rect x="86" y="9" width="15" height="14" rx="4" className="fill-current" />
          <path d="M103 13h5M103 19h5" />
        </g>
      </svg>
      {/* The plate of Conexus is ink in both themes, so the mark keeps its gold. */}
      <span className={cn(plate, 'bg-ink [color-scheme:light] dark:bg-surface-4')}>
        <ConexusMark size={small ? 22 : 32} working={props.state === 'testing'} />
      </span>
    </div>
  )
}
