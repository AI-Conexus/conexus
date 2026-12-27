import type { FailureCode } from '@conexus/contracts'
import { COMPANY_NAME_MAX_LENGTH, LEGAL_NAME_MAX_LENGTH } from '@conexus/contracts'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { TextField, useSchemaForm } from '../../../components/form.tsx'
import { HubFailure } from '../../../platform/hub.ts'

/** The refusals that belong on a field of the registration or the correction (web W23). */
const FIELD_OF: Partial<Record<FailureCode, 'cnpj' | 'ownerEmail'>> = {
  CLIENT_EXISTS: 'cnpj',
  CLIENT_OWNER_IS_OPERATOR: 'ownerEmail',
}

/**
 * A deletion confirmed by the client's exact name: its form, and whether the name is typed yet, so
 * the confirm button stays off until it is and Enter cannot confirm without it.
 */
export function useNameConfirmation(name: string) {
  const form = useSchemaForm(z.object({ name: z.literal(name) }), { name: '' })
  return { form, ready: form.watch('name') === name }
}

export function fieldOf(error: unknown) {
  return error instanceof HubFailure ? FIELD_OF[error.code] : undefined
}

/** Whether the Hub may have saved: the answer was cut, or did not settle the write (code C37). */
export function undecided(error: unknown): boolean {
  return !(error instanceof HubFailure) || error.outcomeUnknown
}

/** The company's data, the same in the registration and the correction. */
export function ClientFields() {
  const { t } = useTranslation('operations')
  return (
    <>
      <TextField
        name="cnpj"
        label={t('cnpj')}
        type="text"
        autoComplete="off"
        invalid={t('fields.cnpjInvalid')}
      />
      <TextField
        name="legalName"
        label={t('fields.legalName')}
        type="text"
        autoComplete="off"
        invalid={t('fields.legalNameRule', { legalNameMaxLength: LEGAL_NAME_MAX_LENGTH })}
      />
      <TextField
        name="name"
        label={t('fields.displayName')}
        type="text"
        autoComplete="off"
        invalid={t('fields.displayNameRule', { companyNameMaxLength: COMPANY_NAME_MAX_LENGTH })}
      />
    </>
  )
}
