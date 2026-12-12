import type { CompanyId, TreatedTables } from '@conexus/hub-api'
import { useMutation } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { isOpen, sendTreatmentRun } from '../api/queries.ts'
import { runTopText } from '../utils/run-sentences.ts'
import { StopRun } from './treatment-stop.tsx'

/** Tratar agora, and Parar beside it while a run is open; a request the Hub refuses says its sentence. */
export function RunBar(props: { companyId: CompanyId; run: TreatedTables['lastRun'] }) {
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
  const top = runTopText(run)
  return (
    <div className="flex flex-wrap items-center gap-md">
      <Button
        ref={runNow}
        variant="primary"
        disabled={open || send.isPending}
        onClick={() => send.mutate({ params: { companyId } })}
      >
        {i18n.t('treatment:runNow')}
      </Button>
      {open && <StopRun companyId={companyId} run={run} />}
      {top !== null &&
        (run?.state === 'FAILED' ? (
          <Alert tone="danger" className="basis-full">
            {top}
          </Alert>
        ) : (
          <p className="basis-full text-text-2">{top}</p>
        ))}
      {send.isError && (
        <Alert tone="danger" className="basis-full">
          {sentenceOf(send.error)}
        </Alert>
      )}
    </div>
  )
}
