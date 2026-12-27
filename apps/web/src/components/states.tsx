import type { FailureCode } from '@conexus/contracts'
import { FAILURES } from '@conexus/contracts'
import { Link, useRouter } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ConexusWordmark } from '../brand/mark.tsx'
import { cn } from '../platform/cn.ts'
import { failureAction, failurePhrase } from '../platform/failure-sentence.ts'
import { sentenceOf, supportLineOf } from '../platform/hub.ts'
import { useInitialAction } from '../platform/initial.ts'
import { useInEntry } from './layouts/entry/entry-scene.ts'
import { useInFrame, useMissingMargin } from './layouts/hub-layout.tsx'
import { PageHeader } from './page-header.tsx'
import { Alert } from './ui/alert.tsx'
import { Button, buttonVariants } from './ui/button.tsx'
import { Skeleton } from './ui/skeleton.tsx'

/** A whole page, centred; inside a frame, the content area without a second `main` (web W34). */
function Centred({ children }: { children: ReactNode }) {
  const inner = (
    <div className="flex max-w-message flex-col items-center gap-lg text-center">{children}</div>
  )
  const inFrame = useInFrame()
  // The entry layout has its own `main` and its column.
  if (useInEntry()) return <div className="flex flex-col items-start gap-lg">{children}</div>
  if (inFrame) return <div className="grid flex-1 place-items-center">{inner}</div>
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas p-lg pt-[max(1rem,env(safe-area-inset-top))]">
      {inner}
    </main>
  )
}

/**
 * The router's wait while a page loads (web W17): inside a frame the frame stays and only the
 * content becomes a skeleton; with no frame yet, the wordmark.
 */
export function Loading() {
  const { t } = useTranslation('common')
  const margin = useMissingMargin()
  const inEntry = useInEntry()
  if (useInFrame()) {
    return (
      <div
        role="status"
        aria-label={t('states.loading')}
        className={cn('flex flex-col gap-lg', margin)}
      >
        <Skeleton className="h-7 w-48" />
        <Skeleton className="w-full max-w-message" />
        <Skeleton className="w-2/3 max-w-message" />
      </div>
    )
  }
  return (
    <Centred>
      {!inEntry && <ConexusWordmark arrive />}
      <p role="status" className="text-text-2">
        {t('states.opening')}
      </p>
    </Centred>
  )
}

/** A page that could not open: the failure's words by code, and "Tentar de novo" only on RETRY. */
export function Failure({
  code,
  onRetry,
  support,
}: {
  code: FailureCode
  onRetry: () => void
  /** The line with the code to pass to support, when the failure is ours. */
  support?: string | undefined
}) {
  const { t } = useTranslation('common')
  const row = FAILURES[code]
  const inFrame = useInFrame()
  const inEntry = useInEntry()
  return (
    <Centred>
      {!inFrame && !inEntry && <ConexusWordmark />}
      <PageHeader title={inFrame ? t('states.pageFailed') : t('states.hubFailed')} />
      <p role="alert">
        {failurePhrase(code)} {failureAction(code)}
      </p>
      {support !== undefined && <p className="text-text-2">{support}</p>}
      {row.actionKind === 'INITIAL' && <InitialLink />}
      {row.actionKind === 'RETRY' && (
        <Button variant="primary" onClick={onRetry}>
          {t('actions.retry')}
        </Button>
      )}
    </Centred>
  )
}

/** A part of a page that could not load: the sentence and "Tentar de novo". */
export function ReadFailure({
  text,
  onRetry,
  support,
}: {
  text: string
  onRetry: () => void
  support?: string | undefined
}) {
  const { t } = useTranslation('common')
  return (
    <div className="flex flex-col items-start gap-md">
      <Alert tone="danger">{text}</Alert>
      {support !== undefined && <p className="text-text-2">{support}</p>}
      <Button onClick={onRetry}>{t('actions.retry')}</Button>
    </div>
  )
}

/** A route's `errorComponent` for a page whose read failed: the sentence and a way to read again. */
export function RouteReadFailure({ error, reset }: { error: unknown; reset: () => void }) {
  const router = useRouter()
  const margin = useMissingMargin()
  return (
    <div className={margin}>
      <ReadFailure
        text={sentenceOf(error)}
        support={supportLineOf(error)}
        onRetry={() => void router.invalidate().then(reset)}
      />
    </div>
  )
}

function InitialLink() {
  const initial = useInitialAction()
  return (
    <Link to={initial.to} className={buttonVariants()}>
      {initial.label}
    </Link>
  )
}

/**
 * A page that does not exist for this person. Inside a frame it stays in the content area with
 * "Voltar ao início", the way back it has alone too (code.md). `hint` is one more line a place adds.
 */
export function NotFound({ hint }: { hint?: string }) {
  const { t } = useTranslation('common')
  const inFrame = useInFrame()
  const inEntry = useInEntry()
  return (
    <Centred>
      {!inFrame && !inEntry && <ConexusWordmark />}
      <PageHeader title={failurePhrase('NOT_FOUND')} />
      <p className="text-text-2">{failureAction('NOT_FOUND')}</p>
      {hint !== undefined && <p className="text-text-2">{hint}</p>}
      {inFrame ? (
        <Link to="/" className={buttonVariants()}>
          {t('actions.backHome')}
        </Link>
      ) : (
        <InitialLink />
      )}
    </Centred>
  )
}

/** A list with nothing in it yet: one sentence in the grey of a subtitle (web W22). */
export function Empty({ children }: { children: ReactNode }) {
  return <p className="text-text-2">{children}</p>
}
