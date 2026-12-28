import { CheckIcon, XIcon } from 'lucide-react'
import { motion } from 'motion/react'
import { usePop } from '../brand/motion.ts'
import { cn } from '../lib/cn.ts'

/** Whether an answer was right, said by the icon and its name, then the colour. */
export function AnswerMark({ right, label }: { right: boolean; label: string }) {
  const pop = usePop()
  const Icon = right ? CheckIcon : XIcon
  return (
    <motion.span
      {...pop}
      role="img"
      aria-label={label}
      className={cn(
        'grid size-6 flex-none place-items-center rounded-pill',
        right ? 'bg-success/16 text-success-text' : 'bg-danger/16 text-danger-text',
      )}
    >
      <Icon aria-hidden="true" className="size-3.5" />
    </motion.span>
  )
}
