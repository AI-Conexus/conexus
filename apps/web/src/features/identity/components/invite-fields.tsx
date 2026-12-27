import type { ReactNode } from 'react'
import { useState } from 'react'
import type { DefaultValues, Path } from 'react-hook-form'
import { Controller, useFormContext } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import type { z } from 'zod'
import {
  Form,
  FormAlert,
  SubmitButton,
  setServerError,
  TextField,
  useFieldError,
  useSchemaForm,
} from '../../../components/form.tsx'
import { Field, FieldError, FieldLabel } from '../../../components/ui/field.tsx'
import { Notice } from '../../../components/ui/notice.tsx'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../components/ui/select.tsx'
import { useAttemptKey } from '../../../platform/attempt-key.ts'
import { HubFailure } from '../../../platform/hub.ts'

export type RoleOption = { value: string; label: string }

function RoleField({ options }: { options: readonly RoleOption[] }) {
  const { t } = useTranslation('identity')
  const { control } = useFormContext()
  const shown = useFieldError('role')
  return (
    <Field {...shown.field}>
      <FieldLabel htmlFor={shown.id}>{t('role')}</FieldLabel>
      <Controller
        name="role"
        control={control}
        render={({ field }) => (
          <Select id={shown.id} value={field.value} onValueChange={field.onChange} items={options}>
            <SelectTrigger {...shown.control}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />
      <FieldError id={shown.errorId}>{shown.message}</FieldError>
    </Field>
  )
}

/**
 * The e-mail and role of an invitation, and its send: one attempt key per try (web W24), the Hub's
 * refusal on the field its code blames, "Convite enviado para …" after a send. The company's
 * invitation and an app's differ only in the schema, the roles on offer and the write.
 */
export function InviteFields<I extends { email: string; role: string | null }, O extends I>(props: {
  schema: z.ZodType<O, I>
  defaults: DefaultValues<I>
  options: readonly RoleOption[]
  fieldOf: Partial<Record<string, Path<I>>>
  send: (values: O, attemptKey: string) => Promise<{ email: string }>
  idle: string
  /** A field of the caller's own, outside the form's values, after the role. */
  children?: ReactNode
}) {
  const { t } = useTranslation('identity')
  const attempt = useAttemptKey()
  const form = useSchemaForm(props.schema, props.defaults)
  const [sentTo, setSentTo] = useState<string>()

  async function submit(values: O) {
    try {
      const done = await attempt((attemptKey) => props.send(values, attemptKey))
      form.reset({ ...values, email: '' }, { keepIsSubmitSuccessful: true })
      setSentTo(done.email)
    } catch (error) {
      const field =
        error instanceof HubFailure ? props.fieldOf[error.authCode ?? error.code] : undefined
      setServerError(form, error, field)
    }
  }

  return (
    <Form form={form} onSubmit={submit}>
      <TextField
        name="email"
        label={t('email')}
        type="email"
        autoComplete="off"
        invalid={t('emailMissing')}
      />
      {props.options.length > 0 && <RoleField options={props.options} />}
      {props.children}
      <FormAlert />
      {/* React Hook Form clears `isSubmitSuccessful` on the next submit, a refused one included. */}
      {form.formState.isSubmitSuccessful && sentTo !== undefined && (
        <Notice>{t('invite.sentTo', { sentTo })}</Notice>
      )}
      <SubmitButton idle={props.idle} pending={t('sending')} />
    </Form>
  )
}
