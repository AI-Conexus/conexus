import type { CompanyId } from '@conexus/hub-api'
import { useMutation } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Alert } from '../../../components/ui/alert.tsx'
import { AlertDialog, AlertDialogContent } from '../../../components/ui/alert-dialog.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { sendTreatmentStop } from '../api/queries.ts'

/**
 * Parar, beside Tratar agora while a run is open: it asks first, and once the Hub keeps the request
 * the button reads "Parando…" and keeps the keyboard focus until the run closes. A refused request
 * says its sentence and the button asks again; a run the Hub still holds as asked is refused for
 * this run only, so the next one starts clean.
 */
export function StopRun(props: {
  companyId: CompanyId
  run: { since: string; stopping: boolean }
}) {
  const { companyId, run } = props
  const stop = useMutation(sendTreatmentStop)
  const cancel = useRef<HTMLButtonElement>(null)
  const [asking, setAsking] = useState(false)
  const [refused, setRefused] = useState<{ since: string; sentence: string } | null>(null)
  const refusal = refused?.since === run.since ? refused.sentence : null
  const stopping = run.stopping && refusal === null

  async function send() {
    setRefused(null)
    try {
      await stop.mutateAsync({ params: { companyId } })
    } catch (error) {
      setRefused({ since: run.since, sentence: sentenceOf(error) })
    }
    setAsking(false)
  }

  return (
    <>
      <Button disabled={stopping} focusableWhenDisabled={stopping} onClick={() => setAsking(true)}>
        {stopping ? i18n.t('treatment:stop.stopping') : i18n.t('treatment:stop.button')}
      </Button>
      {refusal !== null && (
        <Alert tone="danger" className="basis-full">
          {refusal}
        </Alert>
      )}
      <AlertDialog open={asking} onOpenChange={(open) => open || setAsking(false)}>
        <AlertDialogContent
          title={i18n.t('treatment:stop.title')}
          description={i18n.t('treatment:stop.lead')}
          initialFocus={cancel}
        >
          <div className="flex flex-wrap gap-md">
            <Button variant="danger-confirm" disabled={stop.isPending} onClick={() => void send()}>
              {i18n.t('treatment:stop.button')}
            </Button>
            <Button ref={cancel} onClick={() => setAsking(false)}>
              {i18n.t('treatment:cancel')}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
