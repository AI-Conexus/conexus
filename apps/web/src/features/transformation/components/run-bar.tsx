import type { CompanyId, TreatedTables } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { RefreshCwIcon } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { isOpen, sendTreatmentRun } from '../api/queries.ts'
import { StopRun } from './treatment-stop.tsx'

/** Rodar agora, and Parar beside it while a run is open; a request the Hub refuses says its sentence. The run's own line is the section's. */
export function RunBar(props: {
  companyId: CompanyId
  run: TreatedTables['lastRun']
  /** The button's look where it stands: `primary` on the banner of a table that failed, the one thing to do there. */
  variant?: 'default' | 'ghost' | 'primary'
}) {
  const { companyId, run } = props
  const send = useMutation(sendTreatmentRun)
  const open = isOpen(run)
  const runNow = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(open)
  // Parar leaves with the run; a focus it held goes to the button that starts the next one, not to the body.
  useEffect(() => {
    if (wasOpen.current && !open && document.activeElement === document.body)
      runNow.current?.focus()
    wasOpen.current = open
  }, [open])
  return (
    <div className="flex flex-wrap items-center gap-md">
      <Button
        ref={runNow}
        variant={props.variant ?? 'default'}
        disabled={open || send.isPending}
        onClick={() => send.mutate({ params: { companyId } })}
      >
        <RefreshCwIcon aria-hidden="true" />
        {i18n.t('treatment:runNow')}
      </Button>
      {open && <StopRun companyId={companyId} run={run} />}
      {send.isError && (
        <Alert tone="danger" className="basis-full">
          {sentenceOf(send.error)}
        </Alert>
      )}
    </div>
  )
}
