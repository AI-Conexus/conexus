import type { ComponentProps } from 'react'
import { cn } from '../../platform/cn.ts'

// Copied from shadcn's base-nova `card` (the shape: a surface, its content and its footer),
// painted with brand tokens: white, its edge a shadow (design V19).
export function Card({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="card"
      data-raised=""
      className={cn(
        'flex min-w-0 flex-col items-start gap-sm rounded-card border border-transparent bg-raised shadow-1 p-md text-text',
        className,
      )}
      {...props}
    />
  )
}

export function CardContent({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="card-content" className={cn('min-w-0', className)} {...props} />
}

export function CardFooter({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="card-footer" className={cn('flex items-center', className)} {...props} />
}
