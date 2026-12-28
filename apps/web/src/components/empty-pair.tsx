import { motion } from 'motion/react'
import { useGrow, useRise, useSlide, useStill } from '../brand/motion.ts'

/** A line of a sheet, filling to its share of the sheet's width. */
function Line({ share, delay }: { share: number; delay: number }) {
  const grow = useGrow(share, delay)
  return <motion.span {...grow} className="block h-2 origin-left rounded-pill bg-surface-4" />
}

/** One of the two sheets, drawn small, coming from its side. */
function Sheet({ from, lines }: { from: number; lines: readonly number[] }) {
  const slide = useSlide(from, 0.1)
  return (
    <motion.div {...slide} className="grid w-24 gap-xs rounded-object bg-raised p-sm shadow-2">
      {lines.map((share, at) => (
        <Line key={share} share={share} delay={0.3 + at * 0.08} />
      ))}
    </motion.div>
  )
}

/** Where two things are yet to be compared: two empty sheets and the words. */
export function EmptyPair({ sentence }: { sentence: string }) {
  const rise = useRise()
  // Remounted when the person turns motion off, so an entry under way stands at its end.
  const still = useStill()
  return (
    <motion.div
      key={String(still)}
      {...rise}
      className="grid justify-items-center gap-lg rounded-card px-lg py-2xl shadow-ring"
    >
      <div aria-hidden="true" className="flex items-center gap-sm">
        <Sheet from={-24} lines={[0.8, 0.55, 0.68]} />
        <Sheet from={24} lines={[0.95, 0.7, 0.83]} />
      </div>
      <p className="text-title">{sentence}</p>
    </motion.div>
  )
}
