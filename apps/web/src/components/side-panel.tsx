import { XIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from './ui/button.tsx'
import { Sheet, SheetContent } from './ui/sheet.tsx'

const NARROW = '(max-width: 1023px)'

function subscribe(changed: () => void): () => void {
  const query = globalThis.matchMedia(NARROW)
  query.addEventListener('change', changed)
  return () => query.removeEventListener('change', changed)
}

function narrow(): boolean {
  return globalThis.matchMedia(NARROW).matches
}

/** One fact of the panel's `<dl>`: its label at the left and its value at the right, both wrapping in the narrow column. */
export function PanelFact(props: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-md border-line border-b py-sm last:border-b-0">
      <dt className="shrink-0 text-text-2">{props.label}</dt>
      <dd className="min-w-0 text-right wrap-anywhere">{props.children}</dd>
    </div>
  )
}

/** A fact's value that opens what it tells, drawn as the value's own text. */
export function PanelFactButton(props: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className="cursor-pointer text-right underline-offset-2 hover:underline"
      onClick={props.onClick}
    >
      {props.children}
    </button>
  )
}

/**
 * The panel beside a page: closed until asked, a column on a wide screen and a sheet over the
 * page below 1024 px, with Fechar.
 */
export function SidePanel(props: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const { t } = useTranslation('common')
  const isNarrow = useSyncExternalStore(subscribe, narrow)
  if (!props.open) return null
  if (isNarrow) {
    return (
      <Sheet open onOpenChange={(open) => !open && props.onClose()}>
        <SheetContent side="right" title={props.title} closeLabel={t('actions.close')}>
          {props.children}
        </SheetContent>
      </Sheet>
    )
  }
  return (
    <aside
      aria-label={props.title}
      className="flex w-80 shrink-0 flex-col gap-md rounded-object bg-raised p-lg shadow-1"
    >
      <div className="flex items-start justify-between gap-md">
        <h2 className="font-display text-title">{props.title}</h2>
        <Button variant="ghost" size="icon" aria-label={t('actions.close')} onClick={props.onClose}>
          <XIcon aria-hidden="true" />
        </Button>
      </div>
      {props.children}
    </aside>
  )
}
