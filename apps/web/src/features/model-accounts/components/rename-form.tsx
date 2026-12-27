import type { CompanyId, ModelAccount } from '@conexus/contracts'
import { ACCOUNT_LABEL_MAX_LENGTH, changeModelAccount } from '@conexus/contracts'
import { useEffect, useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { SeenNotice } from '../../../components/changed-notice.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { FieldError } from '../../../components/ui/field.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { Label } from '../../../components/ui/label.tsx'
import { shownOnScreen, useEdit } from '../../../platform/use-edit.ts'
import { sendChange } from '../api/queries.ts'
import { refusalText } from '../utils/accounts.ts'

/** The new name of an account, over the name the person saw; the field takes focus as it opens. */
export function RenameForm(props: {
  companyId: CompanyId
  account: ModelAccount
  /** The account was removed meanwhile. */
  gone: boolean
  onClose: () => void
}) {
  const { t } = useTranslation('model-accounts')
  const { companyId, account } = props
  const edit = useEdit(
    changeModelAccount,
    sendChange,
    { params: { companyId, accountId: account.id } },
    { label: account.label, state: account.state },
    !props.gone,
  )
  const label = edit.value.label
  const send = edit.write
  const field = useRef<HTMLInputElement>(null)
  const id = useId()
  useEffect(() => field.current?.focus(), [])

  async function save() {
    if (await edit.save()) props.onClose()
  }

  function see() {
    edit.reopen()
    if (props.gone) props.onClose()
  }

  // Removed with nothing typed: the screen only updates.
  if (props.gone && !edit.dirty) return null

  return (
    <form
      className="flex basis-full flex-col gap-sm"
      onSubmit={(event) => {
        event.preventDefault()
        void save().catch(shownOnScreen)
      }}
      onKeyDown={(event) => event.key === 'Escape' && props.onClose()}
    >
      <Label htmlFor={id}>{t('rename.label', { label: account.label })}</Label>
      <Input
        id={id}
        ref={field}
        value={label}
        maxLength={ACCOUNT_LABEL_MAX_LENGTH}
        autoComplete="off"
        onChange={(event) => edit.set('label', event.target.value)}
      />
      {edit.changed ? (
        <SeenNotice error={edit.refused} onSee={see} />
      ) : (
        <FieldError>{send.isError ? refusalText(send.error) : undefined}</FieldError>
      )}
      <div hidden={edit.gone} className="flex flex-wrap gap-md">
        <Button
          type="submit"
          variant="primary"
          disabled={send.isPending || label.trim() === '' || label.trim() === account.label}
        >
          {send.isPending ? t('saving') : t('rename.save')}
        </Button>
        <Button type="button" disabled={send.isPending} onClick={props.onClose}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  )
}
