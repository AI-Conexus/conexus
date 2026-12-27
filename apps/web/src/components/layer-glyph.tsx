import type { LakeLayer } from '@conexus/contracts'
import { useId } from 'react'
import { cn } from '../platform/cn.ts'
import { layerName } from '../platform/lake-layers.ts'

/** How full each layer's circle is: Bronze empty, Prata half, Ouro whole. */
const FILL: Record<LakeLayer, string | null> = {
  bronze: null,
  silver: 'M8 2a6 6 0 0 1 0 12Z',
  gold: 'M8 2a6 6 0 1 1 0 12a6 6 0 0 1 0-12Z',
}

/**
 * A layer's circle, how far the data has come in ipê (design V5): edged in `layer-rim`, filled from
 * `layer-from` to `layer-to`. It stands beside the layer's name, never instead of it.
 */
export function LayerRing(props: { layer: LakeLayer; className?: string }) {
  const id = useId()
  const fill = FILL[props.layer]
  return (
    <svg
      data-slot="layer-ring"
      data-layer={props.layer}
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={cn('size-3 shrink-0 text-layer-rim', props.className)}
    >
      {fill !== null && (
        <>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" className="[stop-color:var(--color-layer-from)]" />
            <stop offset="1" className="[stop-color:var(--color-layer-to)]" />
          </linearGradient>
          <path d={fill} fill={`url(#${id})`} />
        </>
      )}
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  )
}

/** A layer's circle before its name, as the title of a list or the state line of a table names it. */
export function LayerGlyph(props: { layer: LakeLayer; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-xs', props.className)}>
      <LayerRing layer={props.layer} />
      {layerName(props.layer)}
    </span>
  )
}
