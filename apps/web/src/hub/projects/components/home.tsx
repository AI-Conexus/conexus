import type { ReactNode } from 'react'
import { PageHeader } from '../../../components/page-header.tsx'

/**
 * A company's Início (web W29), on one axis (design V59): `aside` first, for what the company still
 * needs, then the greeting `title` centred over `start`, the block that lists the Projetos and
 * starts one.
 */
export function Home(props: { aside?: ReactNode; title: string; start: ReactNode }) {
  return (
    <div className="axis flex flex-col gap-3xl pb-2xl">
      {props.aside}
      <section aria-labelledby="start-title" className="flex flex-col gap-xl">
        <PageHeader
          level="hero"
          className="text-center"
          title={<span id="start-title">{props.title}</span>}
        />
        {props.start}
      </section>
    </div>
  )
}
