import { CopyIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { CutText } from './cut-text.tsx'
import { CodeBlockCopyButton } from './ui/code-block.tsx'

/** A table's whole SQL name, `<layer>.<name>`, at the size of the heading it titles, with the button that copies it. A phone shows it whole. */
export function SqlName(props: { name: string }): ReactNode {
  const { t } = useTranslation('common')
  return (
    <span className="flex min-w-0 items-center gap-x-xs max-md:flex-wrap">
      <code className="min-w-0 font-mono">
        <CutText text={props.name} className="max-md:*:wrap-anywhere max-md:*:whitespace-normal" />
      </code>
      <CodeBlockCopyButton
        value={props.name}
        variant="ghost"
        size="sm"
        aria-label={t('copy.name', { name: props.name })}
        done={t('copy.done')}
      >
        <CopyIcon aria-hidden="true" />
      </CodeBlockCopyButton>
    </span>
  )
}
