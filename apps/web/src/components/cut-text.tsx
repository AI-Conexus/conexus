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
    // A new text is measured anew: the box may keep its size.
    <span key={props.text} ref={measure} className="block truncate">
      {props.text}
    </span>
  )
  if (!cut) return <span className={cn('block min-w-0', props.className)}>{line}</span>
  return (
    <Popover>
      {/* On touch the press area is 44px. In a row it takes no room; stacked on a phone it does,
          so it never lies over the sentence above or below. */}
      <PopoverTrigger
        className={cn(
          'min-w-0 max-w-full cursor-pointer rounded-control text-left pointer-coarse:py-3 md:pointer-coarse:-my-3',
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
