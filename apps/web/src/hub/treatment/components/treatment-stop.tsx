import type { CompanyId } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../../components/ui/alert.tsx'
import { AlertDialog, AlertDialogContent } from '../../../components/ui/alert-dialog.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { sendTreatmentStop } from '../api/queries.ts'

/**
 * Parar, beside Rodar agora while a run is open: it asks first, and once the Hub keeps the request
 * the button reads "Parando…" and keeps the keyboard focus until the run closes. A refused request
 * says its sentence and the button asks again; a run the Hub still holds as asked is refused for
 * this run only, so the next one starts clean.
 */
export function StopRun(props: {
  companyId: CompanyId
  run: { since: string; stopping: boolean }
}) {
  const { t } = useTranslation('treatment')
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
        {stopping ? t('stop.stopping') : t('stop.button')}
      </Button>
      {refusal !== null && (
        <Alert tone="danger" className="basis-full">
          {refusal}
        </Alert>
      )}
      <AlertDialog open={asking} onOpenChange={(open) => open || setAsking(false)}>
        <AlertDialogContent
          title={t('stop.title')}
          description={t('stop.lead')}
          initialFocus={cancel}
        >
          <div className="flex flex-wrap gap-md">
            <Button variant="danger-confirm" disabled={stop.isPending} onClick={() => void send()}>
              {t('stop.button')}
            </Button>
            <Button ref={cancel} onClick={() => setAsking(false)}>
              {t('cancel')}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
