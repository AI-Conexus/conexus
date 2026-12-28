import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../lib/cn.ts'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover.tsx'

/**
 * A sentence kept to one line. Where the line cuts it, pressing it shows it whole, by mouse,
 * keyboard or touch; a sentence that fits is plain text.
 */
export function CutText(props: { text: string; className?: string }) {
  const { t } = useTranslation('common')
  const [cut, setCut] = useState(false)
  const measure = useCallback((line: HTMLSpanElement | null) => {
    if (line === null) return
    const observer = new ResizeObserver(() => setCut(line.scrollWidth > line.clientWidth))
    observer.observe(line)
    return () => observer.disconnect()
  }, [])
  const line = (
    <span ref={measure} className="block truncate">
      {props.text}
    </span>
  )
  if (!cut) return <div className={cn('min-w-0', props.className)}>{line}</div>
  return (
    <Popover>
      {/* On touch the press area grows to 44px without moving what stands around it. */}
      <PopoverTrigger
        className={cn(
          'min-w-0 cursor-pointer rounded-control text-left pointer-coarse:-my-3 pointer-coarse:py-3',
          props.className,
        )}
      >
        {line}
      </PopoverTrigger>
      <PopoverContent align="start" aria-label={t('wholeText')} className="w-auto max-w-column">
        <p className="wrap-anywhere">{props.text}</p>
      </PopoverContent>
    </Popover>
  )
}
