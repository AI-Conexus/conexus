import type { Project } from '@conexus/hub-api'
import { FrameEntry } from '@conexus/hub-api'
import { useMutation } from '@tanstack/react-query'
import { getRouteApi, useNavigate } from '@tanstack/react-router'
import {
  ExternalLinkIcon,
  LockIcon,
  MonitorIcon,
  RotateCwIcon,
  SmartphoneIcon,
  TriangleAlertIcon,
  XIcon,
} from 'lucide-react'
import type { ReactElement } from 'react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../../../components/ui/alert.tsx'
import { Button, buttonVariants } from '../../../../components/ui/button.tsx'
import { Separator } from '../../../../components/ui/separator.tsx'
import { ToggleGroup, ToggleGroupItem } from '../../../../components/ui/toggle-group.tsx'
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../../components/ui/tooltip.tsx'
import { cn } from '../../../../platform/cn.ts'
import { sentenceOf } from '../../../../platform/hub.ts'
import { pageStorage } from '../../../../platform/storage.ts'
import { useIsMobile } from '../../../../platform/use-mobile.ts'
import { View } from '../../../projects/utils/search.ts'
import { sendFrameHandoff } from './queries.ts'
import { Stage } from './stage.tsx'
import { isAppleWebKitBrowser } from './webkit.ts'

type FrameView = 'computer' | 'phone'
type FrameState = { kind: 'framed'; src: string } | { kind: 'refused'; error: unknown }
type NoticeState = 'open' | 'closed'

const NOTICE_CLOSED = 'conexus-preview-notice-closed'

const storage = pageStorage('session')

const route = getRouteApi('/_app/companies/$companyId/projects/$projectId')

/** A control of the window's bar, named by its tooltip and for a screen reader. */
function Tip({ label, children }: { label: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/** Computador or Celular, kept in the address like the list state of web W18. */
function ViewSwitch({ view }: { view: FrameView }) {
  const { t } = useTranslation('apps')
  const navigate = useNavigate()
  return (
    <ToggleGroup
      aria-label={t('preview.screenSize')}
      className="w-auto"
      value={[view]}
      onValueChange={(next) => {
        const [chosen] = next
        const parsed = View.safeParse(chosen)
        if (parsed.success) {
          void navigate({ to: '.', search: (previous) => ({ ...previous, view: parsed.data }) })
        }
      }}
    >
      <Tip label={t('preview.computer')}>
        <ToggleGroupItem value="computer" size="icon" aria-label={t('preview.computer')}>
          <MonitorIcon aria-hidden="true" />
        </ToggleGroupItem>
      </Tip>
      <Tip label={t('preview.phone')}>
        <ToggleGroupItem value="phone" size="icon" aria-label={t('preview.phone')}>
          <SmartphoneIcon aria-hidden="true" />
        </ToggleGroupItem>
      </Tip>
    </ToggleGroup>
  )
}

/**
 * The app in its frame, on the Prévia's own host. A frame with no session of the app says so to the
 * Hub (`conexus-entry`), and the Hub's pass takes the frame to the app, signed in; a message from
 * another origin, the published app's included, or from another window is not heard.
 */
function Frame(props: { previewAddress: string; view: FrameView }) {
  const { t } = useTranslation('apps')
  const { previewAddress } = props
  const [state, setState] = useState<FrameState>({
    kind: 'framed',
    src: `https://${previewAddress}/`,
  })
  const frame = useRef<HTMLIFrameElement>(null)
  const { mutate } = useMutation(sendFrameHandoff)
  useEffect(() => {
    function heard(event: MessageEvent) {
      if (
        event.origin !== `https://${previewAddress}` ||
        event.source !== frame.current?.contentWindow
      ) {
        return
      }
      const entry = FrameEntry.safeParse(event.data)
      if (!entry.success) return
      const { host, binding } = entry.data
      mutate(
        { body: { host, binding } },
        {
          onSuccess: ({ location }) => setState({ kind: 'framed', src: location }),
          onError: (error) => setState({ kind: 'refused', error }),
        },
      )
    }
    window.addEventListener('message', heard)
    return () => window.removeEventListener('message', heard)
  }, [previewAddress, mutate])
  if (state.kind === 'refused') {
    return (
      <div className="min-h-0 flex-1 overflow-auto p-xl">
        <Alert tone="danger">{sentenceOf(state.error)}</Alert>
      </div>
    )
  }
  return (
    <div
      className={cn(
        'min-h-0 flex-1 overflow-hidden bg-surface',
        props.view === 'phone' &&
          'md:mx-auto md:mt-sm md:rounded-phone md:border-8 md:border-phone-frame',
      )}
    >
      <iframe
        ref={frame}
        src={state.src}
        title={t('preview.title')}
        sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox"
        className={cn(
          'h-full border-0 bg-surface',
          props.view === 'phone' ? 'w-full md:w-phone' : 'w-full',
        )}
      />
    </div>
  )
}

/**
 * The Prévia of a Projeto: its app in a browser window the Hub draws, whose bar shows the address
 * the Prévia loads; or the Stage before its first app or without that address. Abrir app opens
 * the published app's address.
 */
export function Preview({
  project,
  reloads,
  onReload,
}: {
  project: Project
  reloads: number
  onReload: () => void
}) {
  const { t } = useTranslation('apps')
  const { view = 'computer' } = route.useSearch()
  const isMobile = useIsMobile()
  const [notice, setNotice] = useState<NoticeState>(() =>
    storage.getItem(NOTICE_CLOSED) === 'true' ? 'closed' : 'open',
  )
  const { address, previewAddress, appVersion, publishedVersion } = project
  if (appVersion === null || address === null || previewAddress === null) return <Stage />
  const phone = view === 'phone'
  return (
    <div
      className={cn(
        'flex h-full min-h-0 flex-col bg-surface-3 md:px-lg md:pt-lg',
        phone && 'md:pb-lg',
      )}
    >
      <section
        aria-label={t('preview.title')}
        className={cn(
          'flex min-h-0 flex-1 flex-col bg-surface',
          phone
            ? 'md:items-stretch md:bg-transparent'
            : 'md:overflow-hidden md:rounded-t-object md:border md:border-b-0 md:border-line',
        )}
      >
        <div
          className={cn(
            'grid h-11 shrink-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-sm bg-canvas px-sm md:grid-cols-[1fr_minmax(0,26rem)_1fr] md:bg-transparent',
            phone && 'md:w-phone md:self-center md:px-0 md:grid-cols-[auto_minmax(0,1fr)_auto]',
          )}
        >
          <Tip label={t('preview.reload')}>
            <Button variant="ghost" size="icon" aria-label={t('preview.reload')} onClick={onReload}>
              <RotateCwIcon aria-hidden="true" />
            </Button>
          </Tip>
          <div className="flex h-8 min-w-0 items-center gap-sm rounded-pill bg-surface-3 px-lg md:justify-center max-md:bg-surface">
            <LockIcon className="size-3 shrink-0 text-text-2" aria-hidden="true" />
            <span className="min-w-0 truncate font-mono text-fact text-text">{previewAddress}</span>
            <span className="shrink-0 border-l border-line pl-sm text-label text-text-2 max-md:hidden">
              {t('preview.version', { appVersion })}
            </span>
          </div>
          <div className="flex items-center justify-end gap-sm">
            {isMobile ? (
              publishedVersion !== null && (
                <a
                  href={`https://${address}/`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t('preview.openApp')}
                  className={buttonVariants({ variant: 'ghost', size: 'icon' })}
                >
                  <ExternalLinkIcon aria-hidden="true" />
                </a>
              )
            ) : (
              <ViewSwitch view={view} />
            )}
          </div>
        </div>
        <Separator className={cn(phone && 'md:hidden')} />
        {isAppleWebKitBrowser() && notice === 'open' && (
          <>
            <div
              role="status"
              className={cn(
                'flex flex-wrap items-center gap-md bg-accent-soft px-md py-xs text-label',
                phone &&
                  'md:w-phone md:max-w-full md:self-center md:rounded-control md:border md:border-line',
              )}
            >
              <TriangleAlertIcon className="size-4 shrink-0 text-warning" aria-hidden="true" />
              <p className="min-w-0 flex-1">{t('preview.mayNotOpen')}</p>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('preview.dismiss')}
                onClick={() => {
                  storage.setItem(NOTICE_CLOSED, 'true')
                  setNotice('closed')
                }}
              >
                <XIcon aria-hidden="true" />
              </Button>
            </div>
            <Separator className={cn(phone && 'md:hidden')} />
          </>
        )}
        <Frame key={`${appVersion}-${reloads}`} previewAddress={previewAddress} view={view} />
      </section>
    </div>
  )
}
