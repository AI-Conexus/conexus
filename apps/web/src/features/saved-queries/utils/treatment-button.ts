import type { ReactNode } from 'react'

/**
 * The button that turns a query into a treatment proposal. The route file gives it, so that the
 * Consultas imports nothing of the treatments (web W6).
 */
export type TreatmentButton = (props: { sql: string; label: string }) => ReactNode
