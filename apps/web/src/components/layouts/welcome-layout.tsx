import type { LinkProps } from '@tanstack/react-router'
import { Link } from '@tanstack/react-router'
import { ArrowLeftIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ConexusWordmark } from '../../brand/mark.tsx'
import { cn } from '../../platform/cn.ts'
import { PageHeader } from '../page-header.tsx'

const STEPS = [1, 2, 3] as const

export type WelcomeLayoutProps = {
  step: 1 | 2 | 3
  title: string
  back?: Pick<LinkProps, 'to' | 'params'>
  exit: ReactNode
  children: ReactNode
}

/**
 * The layout of an owner's first entry, without a sidebar (web W33): the mark and "Passo n de 3"
 * with `exit` above, the progress, an optional "Voltar", and the step's title over its content, in
 * one column.
 */
export function WelcomeLayout(props: WelcomeLayoutProps) {
  const { t } = useTranslation('common')
  return (
    <div className="flex min-h-dvh flex-col bg-canvas [--ground:var(--color-canvas)]">
      <header className="flex h-[calc(3.5rem+env(safe-area-inset-top))] items-center gap-md border-b border-line bg-surface px-lg pt-[env(safe-area-inset-top)]">
        <ConexusWordmark word="md" />
        <p className="ml-auto text-label text-text-2">{t('welcome.step', { step: props.step })}</p>
        {props.exit}
      </header>
      <main className="flex flex-1 justify-center p-lg md:items-center">
        <div className="flex w-full max-w-message flex-col gap-xl">
          <div aria-hidden="true" className="flex gap-xs">
            {STEPS.map((step) => (
              <span
                key={step}
                className={cn('h-1 flex-1 rounded-pill', step <= props.step ? 'lit' : 'bg-line')}
              />
            ))}
          </div>
          {props.back && (
            <Link {...props.back} className="flex w-fit items-center gap-xs text-label text-text-2">
              <ArrowLeftIcon aria-hidden="true" className="size-4" />
              {t('actions.back')}
            </Link>
          )}
          <PageHeader level="display" title={props.title} />
          {props.children}
        </div>
      </main>
    </div>
  )
}
