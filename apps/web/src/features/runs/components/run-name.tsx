import type { CompanyId, DataRun } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { SquareFunctionIcon } from 'lucide-react'
import { cn } from '../../../platform/cn.ts'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { ConnectorLogo } from '../../connectors/components/logo.tsx'
import { nameOf } from '../utils/run-sentences.ts'

/** A run's plate and name: the system's logo for a copy, the function mark for a treatment. */
export function RunName(props: { companyId: CompanyId; run: DataRun }) {
  const { run } = props
  const listed = useQuery(connectionsQuery(props.companyId))
  const entry =
    run.kind === 'copy'
      ? listed.data?.connectors.find((one) => one.id === run.connection.connector)
      : undefined
  return (
    <span className="flex min-w-0 items-center gap-sm">
      {entry !== undefined ? (
        <ConnectorLogo entry={entry} small />
      ) : (
        <span className="flex size-5 shrink-0 items-center justify-center rounded-control bg-surface-3 text-text-2">
          {run.kind === 'copy' ? (
            run.connection.name.slice(0, 1)
          ) : (
            <SquareFunctionIcon aria-hidden="true" className="size-3.5" />
          )}
        </span>
      )}
      <span className={cn('min-w-0 truncate', run.kind === 'treatment' && 'font-mono text-fact')}>
        {nameOf(run)}
      </span>
    </span>
  )
}
