import type { CompanyId, CompanyNetworkOpen } from '@conexus/contracts'
import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SettingsSection } from '../../../components/settings-section.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { AlertDialog, AlertDialogContent } from '../../../components/ui/alert-dialog.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Switch } from '../../../components/ui/switch.tsx'
import { dayOf } from '../../../platform/dates.ts'
import { unconfirmedText, writeFailureText } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import {
  closeAllNetworkMutation,
  openAllNetworkMutation,
  openAllNetworkQuery,
} from '../api/queries.ts'

const UNCONFIRMED = unconfirmedText(
  i18n.t('network:unconfirmed.change'),
  i18n.t('network:unconfirmed.seeState'),
)
const WARNING = i18n.t('network:openAll.warning')

function stateOf(open: CompanyNetworkOpen | null): string {
  if (open === null) return i18n.t('network:openAll.off')
  const day = dayOf(open.openedAt)
  return open.openedBy === null
    ? i18n.t('network:openAll.onSince', { day })
    : i18n.t('network:openAll.onBy', { openedBy: open.openedBy, day })
}

function TurnOn(props: { companyId: CompanyId; open: boolean; onClose: () => void }) {
  const { t } = useTranslation('network')
  const send = useMutation(openAllNetworkMutation)
  function close() {
    send.reset()
    props.onClose()
  }
  return (
    <AlertDialog open={props.open} onOpenChange={close}>
      <AlertDialogContent title={t('openAll.confirmTitle')} description={WARNING}>
        {send.isError && <Alert tone="danger">{writeFailureText(send.error, UNCONFIRMED)}</Alert>}
        <div className="flex flex-wrap gap-md">
          <Button
            variant="primary"
            disabled={send.isPending}
            onClick={() =>
              send.mutate({ params: { companyId: props.companyId } }, { onSuccess: close })
            }
          >
            {send.isPending ? t('openAll.turningOn') : t('openAll.turnOn')}
          </Button>
          <Button disabled={send.isPending} onClick={close}>
            {t('openAll.cancel')}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function OpenAll({ companyId, may }: { companyId: CompanyId; may: boolean }) {
  const { t } = useTranslation('network')
  const { open } = useSuspenseQuery(openAllNetworkQuery(companyId)).data
  const turnOff = useMutation(closeAllNetworkMutation)
  const [asking, setAsking] = useState(false)
  return (
    <SettingsSection
      id="open-all"
      title={t('openAll.title')}
      description={t('openAll.description')}
    >
      <div className="flex items-center gap-md">
        {may && (
          <Switch
            aria-labelledby="open-all-title"
            checked={open !== null}
            disabled={turnOff.isPending}
            onCheckedChange={(on) =>
              on ? setAsking(true) : turnOff.mutate({ params: { companyId } })
            }
          />
        )}
        <p>{stateOf(open)}</p>
      </div>
      {!may && <p className="text-text-2">{t('openAll.ownerOnly')}</p>}
      {turnOff.isError && (
        <Alert tone="danger">{writeFailureText(turnOff.error, UNCONFIRMED)}</Alert>
      )}
      {may && <TurnOn companyId={companyId} open={asking} onClose={() => setAsking(false)} />}
    </SettingsSection>
  )
}
