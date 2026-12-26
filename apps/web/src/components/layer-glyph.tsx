import type { LakeLayer } from '@conexus/hub-api'
import { CircleIcon, ContrastIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../platform/cn.ts'
import { layerName } from '../platform/lake-layers.ts'

/** How full each layer's circle is: Bronze empty, Prata half, Ouro whole. */
const GLYPH: Record<LakeLayer, (className: string) => ReactNode> = {
  bronze: (className) => <CircleIcon aria-hidden="true" className={className} />,
  silver: (className) => <ContrastIcon aria-hidden="true" className={className} />,
  gold: (className) => <CircleIcon aria-hidden="true" className={cn(className, 'fill-current')} />,
}

/** A layer's circle alone, where the name is already said beside it. */
export function LayerMark({ layer }: { layer: LakeLayer }) {
  return GLYPH[layer]('size-3 shrink-0')
}

/** A layer's circle before its name, as the title of a list or the state line of a table names it. */
export function LayerGlyph(props: { layer: LakeLayer; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-xs', props.className)}>
      <LayerMark layer={props.layer} />
      {layerName(props.layer)}
    </span>
  )
}
