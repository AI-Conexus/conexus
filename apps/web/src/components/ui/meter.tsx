import { Meter as MeterPrimitive } from '@base-ui/react/meter'
import { cn } from '../../platform/cn.ts'

// Copied from coss ui's `meter` (cosscom/ui@30e2d2b, MIT, `apps/ui/registry/default/ui/meter.tsx`),
// painted with brand tokens: the lit ipê, because what fills it is progress (design V5).
export function Meter({ className, ...props }: MeterPrimitive.Root.Props) {
  return (
    <MeterPrimitive.Root data-slot="meter" className={cn('w-full', className)} {...props}>
      <MeterPrimitive.Track className="block h-1.5 w-full overflow-hidden rounded-pill bg-surface-4">
        <MeterPrimitive.Indicator className="rounded-pill lit transition-[width] duration-state ease-enter motion-reduce:transition-none" />
      </MeterPrimitive.Track>
    </MeterPrimitive.Root>
  )
}
