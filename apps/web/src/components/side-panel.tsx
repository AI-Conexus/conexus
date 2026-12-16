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
  const { t } = useTranslation('copies')
  const isNarrow = useSyncExternalStore(subscribe, narrow)
  if (!props.open) return null
  if (isNarrow) {
    return (
      <Sheet open onOpenChange={(open) => !open && props.onClose()}>
        <SheetContent side="right" title={props.title} closeLabel={t('table.closePanel')}>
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
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('table.closePanel')}
          onClick={props.onClose}
        >
          <XIcon aria-hidden="true" />
        </Button>
      </div>
      {props.children}
    </aside>
  )
}
