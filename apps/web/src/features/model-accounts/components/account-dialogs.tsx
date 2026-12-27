import type { CompanyId, ModelAccount, PersonId } from '@conexus/contracts'
import { assignModelAccount } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import type { ComponentProps } from 'react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { SeenNotice } from '../../../components/changed-notice.tsx'
import type { AlertDialogContent } from '../../../components/ui/alert-dialog.tsx'
import { Checkbox } from '../../../components/ui/checkbox.tsx'
import { shownOnScreen, useEdit } from '../../../platform/use-edit.ts'
import { sendAssignees, sendRemoval } from '../api/queries.ts'
import type { Person } from '../utils/accounts.ts'
import { AccountDialog } from './account-dialog.tsx'

/** A dialog the account's menu opens: the menu holds whether it is open. */
type Subject = {
  companyId: CompanyId
  account: ModelAccount
  open: boolean
  onOpenChange: (open: boolean) => void
  finalFocus: ComponentProps<typeof AlertDialogContent>['finalFocus']
}

/** "Remover": the Hub forgets the credential, and the person is told to end it at the provider too. */
export function RemoveAccount(props: Subject & { providerName: string; onRemoved: () => void }) {
  const { t } = useTranslation('model-accounts')
  const { companyId, account } = props
  const send = useMutation(sendRemoval)
  const advice =
    account.kind === 'api_key'
      ? t('remove.deleteKeyToo', { providerName: props.providerName })
      : t('remove.stopsWorking')

  function remove() {
    send.mutate(
      { params: { companyId, accountId: account.id } },
      {
        onSuccess: () => {
          props.onOpenChange(false)
          props.onRemoved()
        },
      },
    )
  }

  return (
    <AccountDialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      danger
      finalFocus={props.finalFocus}
      title={t('remove.title', { label: account.label })}
      description={t('remove.text', { advice })}
      confirm={{ label: t('remove.confirm'), pending: t('removing') }}
      write={send}
      onConfirm={remove}
    />
  )
}

/** "Dar a pessoas": the list sent is the final one, and with nobody ticked the account is for all. */
export function AssignAccount(props: Subject & { gone: boolean; people: readonly Person[] }) {
  const { t } = useTranslation('model-accounts')
  const { companyId, account, people } = props
  const edit = useEdit(
    assignModelAccount,
    sendAssignees,
    { params: { companyId, accountId: account.id } },
    { personIds: account.assignees },
    !props.gone,
  )
  const picked = edit.value.personIds

  const id = useId()

  function toggle(person: PersonId) {
    edit.set(
      'personIds',
      picked.includes(person) ? picked.filter((one) => one !== person) : [...picked, person],
    )
  }

  function changeOpen(next: boolean) {
    if (next) edit.clear()
    props.onOpenChange(next)
  }

  async function assign() {
    if (await edit.save()) props.onOpenChange(false)
  }

  return (
    <AccountDialog
      open={props.open && (!props.gone || edit.dirty)}
      onOpenChange={changeOpen}
      danger={false}
      finalFocus={props.finalFocus}
      title={t('assign.title', { label: account.label })}
      description={t('assign.text')}
      confirm={{ label: t('save'), pending: t('saving'), disabled: !edit.dirty || edit.gone }}
      write={edit.write}
      onConfirm={() => void assign().catch(shownOnScreen)}
      changedNotice={
        edit.changed ? <SeenNotice error={edit.refused} onSee={edit.reopen} /> : undefined
      }
    >
      <ul aria-label={t('assign.people')} className="flex flex-col gap-xs">
        {people.map((person) => (
          <li key={person.personId}>
            <div className="flex items-center gap-sm text-label">
              <Checkbox
                id={`${id}-${person.personId}`}
                checked={picked.includes(person.personId)}
                onCheckedChange={() => toggle(person.personId)}
              />
              <label htmlFor={`${id}-${person.personId}`}>{person.name}</label>
            </div>
          </li>
        ))}
      </ul>
    </AccountDialog>
  )
}
