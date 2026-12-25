import type { CompanyId, Member } from '@conexus/hub-api'
import { changeMemberRole, FIXED_ROLES, Role } from '@conexus/hub-api'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChangedNotice } from '../../../components/changed-notice.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTrigger,
} from '../../../components/ui/alert-dialog.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Field, FieldLabel } from '../../../components/ui/field.tsx'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../components/ui/select.tsx'
import { HubFailure, sentenceOf, unconfirmedText } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { roleLabel } from '../../../platform/role-label.ts'
import { shownOnScreen, useEdit } from '../../../platform/use-edit.ts'
import {
  forgetCompany,
  leaveCompany,
  removeByOperator,
  removePerson,
  writeMemberRole,
} from '../api/queries.ts'

const UNCONFIRMED = unconfirmedText(
  i18n.t('identity:unconfirmed.change'),
  i18n.t('identity:unconfirmed.seeList'),
)

/** What a failed write says: a refusal the Hub settled in its words, any other as one that may have saved. */
function refusalText(error: unknown): string {
  return error instanceof HubFailure && !error.outcomeUnknown ? sentenceOf(error) : UNCONFIRMED
}

/** The Hub no longer knows the person or the company: the dialog closes and the lists are read again. */
export function isGone(error: unknown): boolean {
  return error instanceof HubFailure && error.code === 'NOT_FOUND'
}

function invitationsNote(count: number, who: string): string {
  if (count === 0) return ''
  return i18n.t('identity:members.invitationsCancelled', { count, who })
}

type Write = { isPending: boolean; error: unknown; isError: boolean; reset: () => void }

/** A confirmation: what it asks, the write's refusal, and the two buttons that answer it. */
export function ActionDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  trigger: { label: string; name: string; danger: boolean }
  title: string
  description: string
  confirm: { label: string; pending: string; disabled?: boolean }
  write: Write
  onConfirm: () => void
  children?: ReactNode
  /** A refusal the dialog says in its own words, where the table's would name a tool. */
  ownRefusal?: (error: unknown) => string | undefined
  /** Said in place of the refusal, when the write was made over another person's change. */
  changedNotice?: ReactNode
}) {
  const { t } = useTranslation('identity')
  const { write, trigger } = props
  function changeOpen(open: boolean) {
    write.reset()
    props.onOpenChange(open)
  }
  return (
    <AlertDialog open={props.open} onOpenChange={changeOpen}>
      <AlertDialogTrigger
        render={
          <Button
            variant={trigger.danger ? 'danger' : 'default'}
            size="sm"
            aria-label={trigger.name}
          />
        }
      >
        {trigger.label}
      </AlertDialogTrigger>
      <AlertDialogContent title={props.title} description={props.description}>
        {props.children}
        {props.changedNotice ??
          (write.isError && !isGone(write.error) && (
            <Alert tone="danger">
              {props.ownRefusal?.(write.error) ?? refusalText(write.error)}
            </Alert>
          ))}
        <div className="flex flex-wrap gap-md">
          <Button
            variant={trigger.danger ? 'danger-confirm' : 'primary'}
            disabled={write.isPending || props.confirm.disabled}
            onClick={props.onConfirm}
          >
            {write.isPending ? props.confirm.pending : props.confirm.label}
          </Button>
          <Button disabled={write.isPending} onClick={() => changeOpen(false)}>
            {t('cancel')}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}

type Door = 'LIBRARY' | 'OPERATOR'
type Subject = { companyId: CompanyId; companyName: string; member: Member; door: Door }

function RemoveMember({ companyId, companyName, member, door }: Subject) {
  const { t } = useTranslation('identity')
  const [open, setOpen] = useState(false)
  const library = useMutation(removePerson)
  const operator = useMutation(removeByOperator)
  const send = door === 'OPERATOR' ? operator : library

  function remove() {
    const vars = { companyId, personId: member.personId }
    const options = {
      onSuccess: () => setOpen(false),
      onError: (error: unknown) => isGone(error) && setOpen(false),
    }
    if (door === 'OPERATOR') {
      operator.mutate({ params: { companyId, personId: member.personId } }, options)
    } else library.mutate(vars, options)
  }

  return (
    <ActionDialog
      open={open}
      onOpenChange={setOpen}
      trigger={{
        label: t('members.remove'),
        name: t('members.removeOf', { name: member.name }),
        danger: true,
      }}
      title={t('members.removeTitle', { name: member.name, companyName })}
      description={t('members.removeText', {
        invitationsSent: invitationsNote(member.invitationsSent, member.name),
      })}
      confirm={{ label: t('members.remove'), pending: t('removing') }}
      write={send}
      onConfirm={remove}
    />
  )
}

function LeaveCompany({ companyId, companyName, member }: Subject) {
  const { t } = useTranslation('identity')
  const [open, setOpen] = useState(false)
  const send = useMutation(leaveCompany)
  const router = useRouter()
  const queryClient = useQueryClient()

  // The company is no longer the person's: its page leaves, and what the cache held of it with it.
  async function left() {
    await router.navigate({ to: '/' })
    forgetCompany(queryClient, companyId)
  }

  function leave() {
    send.mutate({ companyId }, { onSuccess: left, onError: (error) => isGone(error) && left() })
  }

  return (
    <ActionDialog
      open={open}
      onOpenChange={setOpen}
      trigger={{ label: t('members.leave'), name: t('members.leave'), danger: true }}
      title={t('members.leaveTitle', { companyName })}
      description={t('members.leaveText', {
        invitationsSent: invitationsNote(member.invitationsSent, t('members.you')),
      })}
      confirm={{ label: t('members.leave'), pending: t('members.leaving') }}
      write={send}
      onConfirm={leave}
    />
  )
}

function ChangeRole({ companyId, member }: Pick<Subject, 'companyId' | 'member'>) {
  const { t } = useTranslation('identity')
  const [open, setOpen] = useState(false)
  const edit = useEdit(
    changeMemberRole,
    writeMemberRole,
    { params: { companyId, personId: member.personId } },
    { role: member.role },
  )
  const id = useId()
  // The current role is on offer so it shows marked; the Hub's list says which others.
  // From the most to the least privileged, the order of `FIXED_ROLES`.
  const roles = FIXED_ROLES.filter((one) => one === member.role || member.mayChangeTo.includes(one))
  const role = roles.includes(edit.value.role) ? edit.value.role : member.role

  async function change() {
    try {
      if (await edit.save()) setOpen(false)
    } catch (error) {
      // Any other refusal the dialog shows.
      shownOnScreen(error)
      if (isGone(error)) setOpen(false)
    }
  }

  return (
    <ActionDialog
      open={open}
      onOpenChange={(next) => {
        if (next) edit.clear()
        setOpen(next)
      }}
      trigger={{
        label: t('members.changeRole'),
        name: t('members.changeRoleOf', { name: member.name }),
        danger: false,
      }}
      title={t('members.changeRoleTitle', { name: member.name })}
      description={t('members.currentRole', { value: roleLabel(member.role) })}
      confirm={{
        label: t('members.changeRole'),
        pending: t('saving'),
        disabled: !edit.dirty,
      }}
      write={edit.write}
      onConfirm={() => void change()}
      changedNotice={
        edit.changed ? <ChangedNotice error={edit.write.error} onSee={edit.reopen} /> : undefined
      }
    >
      <Field>
        <FieldLabel htmlFor={id}>{t('role')}</FieldLabel>
        <Select
          id={id}
          value={role}
          onValueChange={(next) => edit.set('role', Role.parse(next))}
          items={roles.map((one) => ({ value: one, label: roleLabel(one) }))}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {roles.map((one) => (
              <SelectItem key={one} value={one}>
                {roleLabel(one)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </ActionDialog>
  )
}

/** What the viewer may do to a person, as the Hub's row says (code C26): nothing it does not offer. */
export function MemberActions(props: Subject & { self: boolean }) {
  const { member, self } = props
  return (
    <>
      {member.mayChangeTo.length > 0 && <ChangeRole {...props} />}
      {member.mayRemove && (self ? <LeaveCompany {...props} /> : <RemoveMember {...props} />)}
    </>
  )
}
