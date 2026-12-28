import { motion } from 'motion/react'
import { useArc, useStill } from '../brand/motion.ts'

const ARC = 'M 20 100 A 80 80 0 0 1 180 100'
const LENGTH = 80 * Math.PI

/** What was spent of what may be spent, on a half circle. */
export function CostGauge({ share, spent, limit, label }: Props) {
  const arc = useArc(LENGTH, Math.min(1, Math.max(0, share)))
  const still = useStill()
  return (
    <svg
      key={String(still)}
      viewBox="0 0 200 112"
      role="img"
      aria-label={label}
      className="w-full max-w-64"
    >
      <path
        d={ARC}
        fill="none"
        strokeWidth="14"
        strokeLinecap="round"
        className="stroke-surface-4"
      />
      {share > 0 && (
        <motion.path
          {...arc}
          strokeDasharray={`${LENGTH} ${LENGTH * 2}`}
          d={ARC}
          fill="none"
          strokeWidth="14"
          strokeLinecap="round"
          className="stroke-text"
        />
      )}
      <text x="100" y="86" textAnchor="middle" className="fill-text text-heading tabular-nums">
        {spent}
      </text>
      <text x="100" y="106" textAnchor="middle" className="fill-text-2 text-fact">
        {limit}
      </text>
    </svg>
  )
}

type Props = { share: number; spent: string; limit: string; label: string }
