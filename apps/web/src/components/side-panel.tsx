import { XIcon } from 'lucide-react'
import type { ReactNode, RefObject } from 'react'
import { useEffect, useEffectEvent, useRef, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, quietLink } from './ui/button.tsx'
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
    <div className="flex min-h-row-dense items-center justify-between gap-md py-xs pointer-coarse:min-h-11">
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
      className={`${quietLink} cursor-pointer text-right`}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  )
}

/**
 * Closing the docked column, by Escape as the sheet's own dialog does below 1024 px or by Fechar,
 * sends focus back to the last place it had outside the panel: what opened it, or the cell chosen
 * since. When a tab change has taken that place off the page, focus goes to the tab now open. A
 * layer that took Escape (a menu, a dialog) marks it `defaultPrevented`, so the panel stays.
 */
function useDockedClose(
  docked: boolean,
  panel: RefObject<HTMLElement | null>,
  onClose: () => void,
) {
  const opener = useRef<HTMLElement | null>(null)
  function close() {
    const main = panel.current?.closest('main')
    onClose()
    if (opener.current?.isConnected) opener.current.focus()
    else main?.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus()
  }
  const closeOnEscape = useEffectEvent(close)
  useEffect(() => {
    if (!docked) return
    function remember(target: EventTarget | null) {
      if (target instanceof HTMLElement && panel.current?.contains(target) !== true)
        opener.current = target
    }
    remember(document.activeElement)
    function onFocus(event: FocusEvent) {
      remember(event.target)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      closeOnEscape()
    }
    document.addEventListener('focusin', onFocus)
    globalThis.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('focusin', onFocus)
      globalThis.removeEventListener('keydown', onKeyDown)
    }
  }, [docked, panel])
  return close
}

/**
 * The panel beside a page: closed until asked, a column docked at the page's right on a wide
 * screen, which the button that opened it or Escape closes, and a sheet over the page below
 * 1024 px. `title` names it; `heading` is what the docked column draws at its top, beside Fechar.
 */
export function SidePanel(props: {
  open: boolean
  title: string
  heading: string
  onClose: () => void
  /** Focus moves into the docked column as it opens, as it does into the sheet. */
  takesFocus?: true
  children: ReactNode
}) {
  const { t } = useTranslation('common')
  const isNarrow = useSyncExternalStore(subscribe, narrow)
  const panel = useRef<HTMLElement>(null)
  const docked = props.open && !isNarrow
  const close = useDockedClose(docked, panel, props.onClose)
  const fechar = useRef<HTMLButtonElement>(null)
  // After the effect above, which has noted what opened the panel.
  useEffect(() => {
    if (docked && props.takesFocus) fechar.current?.focus()
  }, [docked, props.takesFocus])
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
      ref={panel}
      aria-label={props.title}
      className="flex w-84 shrink-0 flex-col gap-md overflow-y-auto border-line border-l bg-surface-3 p-lg"
    >
      <div className="flex items-center justify-between gap-md">
        <h2 className="font-semibold">{props.heading}</h2>
        <Button
          ref={fechar}
          variant="ghost"
          size="icon"
          aria-label={t('actions.close')}
          onClick={close}
        >
          <XIcon aria-hidden="true" />
        </Button>
      </div>
      {props.children}
    </aside>
  )
}
