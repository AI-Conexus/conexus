import type { CompanyId } from '@conexus/contracts'
import { addNetworkDomain, NETWORK_LIMITS, NetworkDomain } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import type { z } from 'zod'
import {
  Form,
  FormAlert,
  SubmitButton,
  setWriteError,
  TextField,
  useSchemaForm,
} from '../../../components/form.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Dialog, DialogContent, DialogTrigger } from '../../../components/ui/dialog.tsx'
import { sentenceOfCode, unconfirmedText } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { addNetworkDomainMutation } from '../api/queries.ts'
import { Fact } from './domain-words.tsx'

const UNCONFIRMED = unconfirmedText(
  i18n.t('network:unconfirmed.change'),
  i18n.t('network:unconfirmed.seeList'),
)

const BodyWithCheckedDomain = addNetworkDomain.input.body.extend({
  domain: NetworkDomain,
})

function AddForm({ companyId, onClose }: { companyId: CompanyId; onClose: () => void }) {
  const { t } = useTranslation('network')
  const send = useMutation(addNetworkDomainMutation)
  const form = useSchemaForm(BodyWithCheckedDomain, { domain: '', reason: '' })

  async function submit(body: z.output<typeof BodyWithCheckedDomain>) {
    try {
      await send.mutateAsync({ params: { companyId }, body })
      onClose()
    } catch (error) {
      setWriteError(form, error, UNCONFIRMED, {
        NETWORK_DOMAIN_INVALID: 'domain',
      })
    }
  }

  return (
    <Form form={form} onSubmit={submit}>
      <TextField
        name="domain"
        type="text"
        autoComplete="off"
        label={t('add.domain')}
        invalid={sentenceOfCode('NETWORK_DOMAIN_INVALID')}
        hint={<Trans t={t} i18nKey="add.hint" components={{ fact: <Fact>{null}</Fact> }} />}
      />
      <TextField
        name="reason"
        type="text"
        autoComplete="off"
        label={t('add.reason')}
        hint={t('add.reasonHint', { reason: NETWORK_LIMITS.reason })}
        invalid={t('add.reasonMissing')}
        maxLength={NETWORK_LIMITS.reason}
      />
      <FormAlert />
      <div className="flex flex-wrap gap-md">
        <SubmitButton idle={t('add.add')} pending={t('add.adding')} />
        <Button type="button" disabled={form.formState.isSubmitting} onClick={onClose}>
          {t('add.cancel')}
        </Button>
      </div>
    </Form>
  )
}

export function AddDomain({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('network')
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="primary" />}>{t('add.add')}</DialogTrigger>
      <DialogContent title={t('add.title')}>
        <AddForm companyId={companyId} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}
