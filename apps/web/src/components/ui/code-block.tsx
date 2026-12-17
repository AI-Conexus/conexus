import type { ComponentProps, ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../platform/cn.ts'
import { Button } from './button.tsx'

const NEWLINE = '\n'

// Copied from shadcn's base-nova `code-block` (registry read with shadcn 4.23.0, 2026-10-27),
// painted with brand tokens and cut to the box, its header and the numbered
// lines. The counter reads `counter(line) / ''`, so the numbers are neither selected, copied nor read.
export function CodeBlock({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="code-block"
      className={cn(
        'group/code-block relative flex w-full min-w-0 flex-col overflow-hidden rounded-object border border-transparent bg-raised shadow-1 text-fact text-text',
        className,
      )}
      {...props}
    />
  )
}

export function CodeBlockHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="code-block-header"
      className={cn(
        'flex min-w-0 shrink-0 items-center gap-sm border-b border-line px-md py-sm text-text-2',
        className,
      )}
      {...props}
    />
  )
}

export function CodeBlockTitle({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="code-block-title"
      className={cn('min-w-0 break-all font-mono text-fact text-text', className)}
      {...props}
    />
  )
}

export function CodeBlockContent({ className, children, ...props }: ComponentProps<'pre'>) {
  return (
    <pre
      data-slot="code-block-content"
      data-numbered
      dir="ltr"
      className={cn(
        'min-h-0 min-w-0 overflow-auto px-md py-md text-start font-mono [counter-reset:line]',
        className,
      )}
      {...props}
    >
      <code
        data-slot="code-block-code"
        className="grid min-h-lh min-w-max grid-cols-[auto_1fr] content-start"
      >
        {children}
      </code>
    </pre>
  )
}

/** A line of a difference: kept, gone (red) or new (green). */
type LineChange = 'same' | 'gone' | 'new'

export function CodeBlockLine({
  className,
  children,
  change,
  ...props
}: ComponentProps<'span'> & { change?: LineChange }) {
  return (
    <span
      data-slot="code-block-line"
      data-change={change}
      className={cn(
        'col-span-2 grid min-h-lh grid-cols-subgrid gap-x-md [counter-increment:line] before:min-w-6 before:text-end before:text-text-2 before:select-none before:content-[counter(line)_/_""] data-[change=gone]:bg-danger/10 data-[change=new]:bg-success/10',
        className,
      )}
      {...props}
    >
      {/* An empty line keeps its newline, so copying a selection keeps the blank lines. */}
      <span data-slot="code-block-line-content" className="min-w-0 whitespace-pre">
        {children}
        {NEWLINE}
      </span>
    </span>
  )
}

type Copied = 'IDLE' | 'DONE' | 'FAILED'

/**
 * The registry's `CodeBlockCopyButton` (same name, same `value`), with its words in Portuguese and
 * the failure said: the registry's swallows a refused write (`.catch(() => {})`) and its labels are
 * English, so a person could not tell a copy from a refusal (web W22).
 */
export function CodeBlockCopyButton({
  value,
  children,
  done,
  ...props
}: Omit<ComponentProps<typeof Button>, 'onClick'> & {
  value: string
  children: ReactNode
  done?: string
}) {
  const { t } = useTranslation('common')
  const [copied, setCopied] = useState<Copied>('IDLE')
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied('DONE')
    } catch {
      setCopied('FAILED')
    }
  }
  return (
    <>
      <Button {...props} onClick={() => void copy()}>
        {copied === 'DONE' && done !== undefined ? done : children}
      </Button>
      {copied === 'FAILED' && (
        <span role="status" className="text-fact text-text-2">
          {t('copy.failed')}
        </span>
      )}
    </>
  )
}
