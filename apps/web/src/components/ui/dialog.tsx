import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { XIcon } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../platform/cn.ts'
import { Button } from './button.tsx'

// Copied from shadcn's base-nova `dialog` (Base UI 1.9.0), in the alert dialog's dress: the overlay
// is the canvas, a hairline separates the popup, and its fade stops under reduced motion (design
// V26). A `form` dialog, the default, is a small card in the middle at every width; a `page` dialog,
// for reading a long text, and a `fields` dialog, for a form of several fields with its help, take
// the whole screen under `sm`; an `ask` dialog is the `fields` window above `sm` and the `form`
// card under it, for one field that needs the wider room beside it; a `palette` dialog, the search of
// places, sits high on the screen with its title and close button read only by a screen reader, as
// the approved palette. Its title is the popup's name, its description (when given) what the screen
// reader says after it; the close button says "Fechar" (design V31).
const SHAPE = {
  // A short ask, such as a name: a card in the middle at every width, like AlertDialog.
  form: 'top-1/2 left-1/2 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-column -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-object border border-transparent',
  // Reading a long text: the whole screen under sm, a page-wide window above it.
  page: 'inset-0 overflow-hidden sm:inset-auto sm:top-1/2 sm:left-1/2 sm:max-h-[calc(100dvh-4rem)] sm:w-[calc(100%-4rem)] sm:max-w-page sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-object sm:border sm:border-transparent',
  // Several fields and the help for them: the page's window, narrower, with the body scrolling
  // between a header and a footer that stay in view (see DialogBody and DialogFooter).
  fields:
    'inset-0 overflow-hidden sm:inset-auto sm:top-1/2 sm:left-1/2 sm:max-h-[calc(100dvh-4rem)] sm:w-[calc(100%-4rem)] sm:max-w-wide sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-object sm:border sm:border-transparent',
  // One field with a sentence: the card of `form` under sm, the window of `fields` above it.
  ask: 'top-1/2 left-1/2 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-object border border-transparent sm:max-h-[calc(100dvh-4rem)] sm:w-[calc(100%-4rem)] sm:max-w-wide',
  // A choice with its consequences, as Mover or Dar acesso: the window of `fields`, narrower.
  window:
    'inset-0 overflow-hidden sm:inset-auto sm:top-1/2 sm:left-1/2 sm:max-h-[calc(100dvh-4rem)] sm:w-[calc(100%-4rem)] sm:max-w-window sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-object sm:border sm:border-transparent',
  // The search of places: high on the screen, the field and its list filling the card edge to edge.
  palette:
    'top-[12vh] left-1/2 max-h-[calc(100dvh-6rem)] w-[calc(100%-2rem)] max-w-message -translate-x-1/2 gap-0 overflow-hidden rounded-card p-0',
} as const

export function Dialog(props: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

export function DialogTrigger(props: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

export function DialogContent({
  className,
  title,
  description,
  size = 'form',
  children,
  ...props
}: DialogPrimitive.Popup.Props & {
  title: string
  description?: string
  size?: keyof typeof SHAPE
  children: ReactNode
}) {
  const { t } = useTranslation('common')
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop
        data-slot="dialog-overlay"
        className="fixed inset-0 z-50 bg-canvas opacity-80 transition-opacity duration-window data-ending-style:opacity-0 data-starting-style:opacity-0"
      />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        className={cn(
          'fixed z-50 flex flex-col gap-md bg-raised p-lg text-text shadow-float transition-opacity duration-window data-ending-style:opacity-0 data-starting-style:opacity-0',
          SHAPE[size],
          className,
        )}
        {...props}
      >
        <div className={cn('flex items-start gap-sm', size === 'palette' && 'sr-only')}>
          <DialogPrimitive.Title className="min-w-0 flex-1 break-words font-display text-title">
            {title}
          </DialogPrimitive.Title>
          <DialogPrimitive.Close
            render={<Button variant="ghost" size="icon" aria-label={t('actions.close')} />}
          >
            <XIcon aria-hidden="true" />
          </DialogPrimitive.Close>
        </div>
        {description && (
          <DialogPrimitive.Description className="text-text-2">
            {description}
          </DialogPrimitive.Description>
        )}
        {children}
      </DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  )
}

/** The part of a `fields` dialog that scrolls when the screen is short; the header and footer stay. */
export function DialogBody({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-body"
      className={cn('min-h-0 flex-1 overflow-y-auto', className)}
      {...props}
    />
  )
}

/** What a `fields` dialog keeps in view under its body: the refusal and the buttons. */
export function DialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn('flex flex-col gap-md pt-md', className)}
      {...props}
    />
  )
}
