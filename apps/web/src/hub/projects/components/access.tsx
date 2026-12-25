import type {
  AppAccessList,
  CompanyId,
  FailureCode,
  PersonId,
  ProjectId,
  StateOf,
} from '@conexus/hub-api'
import { changeAppAccess, inviteToApp } from '@conexus/hub-api'
import { useMutation, useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChangedNotice } from '../../../components/changed-notice.tsx'
import { SectionTitle } from '../../../components/list.tsx'
import { NotFound, ReadFailure } from '../../../components/states.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Field, FieldLabel } from '../../../components/ui/field.tsx'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../components/ui/select.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { FramedTable, TableBody, TableCell, TableRow } from '../../../components/ui/table.tsx'
import { dayAndHour, dayAndMonth } from '../../../platform/dates.ts'
import { HubFailure, sentenceOf } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { changesBetween, shownOnScreen, useEdit } from '../../../platform/use-edit.ts'
import { useIsMobile } from '../../../platform/use-mobile.ts'
import { InviteFields } from '../../identity/components/invite-fields.tsx'
import { ActionDialog, isGone } from '../../identity/components/member-actions.tsx'
import { PersonSelect } from '../../identity/components/person-select.tsx'
import {
  appAccessQuery,
  sendAppInvitation,
  sendAppInvitationCancel,
  sendAppRevocation,
  sendAppRole,
} from '../api/queries.ts'
import { useRefusedChanges } from '../hooks/use-refused-changes.ts'

type Scope = { companyId: CompanyId; projectId: ProjectId }
type Roles = AppAccessList['roles']

const EVERY_ROLE = i18n.t('projects:access.allRoles')

const COLUMNS = [
  { name: i18n.t('projects:person') },
  { name: i18n.t('projects:role'), leavesOnPhone: true, width: 'lg:w-52' },
  { name: i18n.t('projects:actions'), leavesOnPhone: true, width: 'lg:w-40' },
]

function labelOf(roles: Roles, name: string | null): string {
  if (name === null) return i18n.t('projects:access.usesApp')
  return roles.find((role) => role.name === name)?.label ?? name
}

/** The three cells of a row on a computer; on a phone the role and the actions move under the name. */
function Cells(props: { main: string; under: string; holds: ReactNode; actions: ReactNode }) {
  const phone = useIsMobile()
  return (
    <>
      <TableCell className="whitespace-normal px-sm">
        <span className="flex flex-col gap-xs">
          <span className="wrap-anywhere">{props.main}</span>
          <span className="wrap-anywhere text-label text-text-2">{props.under}</span>
          {phone && props.holds}
          {phone && <span className="flex flex-col items-stretch gap-sm">{props.actions}</span>}
        </span>
      </TableCell>
      {!phone && <TableCell className="whitespace-normal px-sm">{props.holds}</TableCell>}
      {!phone && (
        <TableCell className="px-sm">
          <span className="flex items-center gap-sm">{props.actions}</span>
        </TableCell>
      )}
    </>
  )
}

function RoleSelect(props: {
  /** Names the field of one person's row; a field with a label of its own takes its `id`. */
  label?: string
  id?: string
  placeholder?: string
  roles: Roles
  value: string | null
  onPick: (role: string) => void
  disabled: boolean
}) {
  const { t } = useTranslation('projects')
  return (
    <Select
      id={props.id}
      value={props.value}
      onValueChange={(next) => next !== null && props.onPick(next)}
      items={props.roles.map((role) => ({ value: role.name, label: role.label }))}
      disabled={props.disabled}
    >
      <SelectTrigger aria-label={props.label}>
        <SelectValue placeholder={props.placeholder ?? t('access.chooseRole')} />
      </SelectTrigger>
      <SelectContent>
        {props.roles.map((role) => (
          <SelectItem key={role.name} value={role.name}>
            {role.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function Refusal({ error, onSee }: { error: unknown; onSee: () => void }) {
  const phone = useIsMobile()
  if (error === null) return null
  return (
    <TableRow>
      <TableCell colSpan={phone ? 1 : 3} className="whitespace-normal px-sm py-sm">
        <ChangedNotice error={error} onSee={onSee} />
      </TableCell>
    </TableRow>
  )
}

function PersonRow(
  props: Scope & {
    person: AppAccessList['people'][number]
    list: AppAccessList
    refused: Error | null
    onRefused: (error: Error | null) => void
  },
) {
  const { t } = useTranslation('projects')
  const { person, list, companyId, projectId } = props
  const [open, setOpen] = useState(false)
  const revoke = useMutation(sendAppRevocation)
  const params = { companyId, projectId, personId: person.personId }
  const change = useEdit(
    changeAppAccess,
    { ...sendAppRole, onError: props.onRefused },
    { params },
    { access: { role: person.role, everyRole: person.everyRole } },
  )
  let role: ReactNode = person.everyRole ? EVERY_ROLE : labelOf(list.roles, person.role)
  if (list.roles.length > 0) {
    role = (
      <span className="flex flex-col gap-xs">
        <RoleSelect
          label={t('access.roleOf', { name: person.name })}
          placeholder={person.everyRole ? EVERY_ROLE : undefined}
          roles={list.roles}
          value={person.roleDeclared ? person.role : null}
          disabled={change.write.isPending}
          // A refusal shows in the row below; the choice goes back to what stands.
          onPick={(next) => {
            props.onRefused(null)
            void change.pick('access', { role: next, everyRole: false }).catch(shownOnScreen)
          }}
        />
        {!person.everyRole && !person.roleDeclared && (
          <span className="text-label text-danger-text">{t('access.staleRole')}</span>
        )}
        {change.write.isSuccess && (
          <span role="status" className="text-label text-fact">
            {t('access.saved')}
          </span>
        )}
      </span>
    )
  }
  return (
    <>
      <TableRow>
        <Cells
          main={person.name}
          under={i18n.t('projects:access.since', {
            email: person.email,
            day: dayAndMonth(person.grantedAt),
          })}
          holds={role}
          actions={
            <ActionDialog
              open={open}
              onOpenChange={setOpen}
              trigger={{
                label: t('access.revoke'),
                name: t('access.revokeOf', { name: person.name }),
                danger: true,
              }}
              title={t('access.revokeTitle', { name: person.name })}
              description={t('access.revokeText')}
              confirm={{ label: t('access.revoke'), pending: t('removing') }}
              write={revoke}
              onConfirm={() =>
                revoke.mutate(
                  { params },
                  {
                    onSuccess: () => setOpen(false),
                    onError: (e) => isGone(e) && setOpen(false),
                  },
                )
              }
            />
          }
        />
      </TableRow>
      <Refusal error={props.refused} onSee={() => props.onRefused(null)} />
    </>
  )
}

function InvitationRow(
  props: Scope & { invitation: AppAccessList['invitations'][number]; list: AppAccessList },
) {
  const { t } = useTranslation('projects')
  const { invitation, list, companyId, projectId } = props
  const cancel = useMutation(sendAppInvitationCancel)
  return (
    <>
      <TableRow>
        <Cells
          main={invitation.email}
          under={t('access.pending', { expiresAt: dayAndHour(invitation.expiresAt) })}
          holds={labelOf(list.roles, invitation.role)}
          actions={
            <Button
              size="sm"
              aria-label={t('access.cancelInviteTo', { email: invitation.email })}
              disabled={cancel.isPending}
              onClick={() =>
                cancel.mutate({ params: { companyId, projectId, invitationId: invitation.id } })
              }
            >
              {cancel.isPending ? t('access.cancelling') : t('access.cancelInvite')}
            </Button>
          }
        />
      </TableRow>
      <Refusal error={cancel.error} onSee={cancel.reset} />
    </>
  )
}

const FIELD_OF: Partial<Record<FailureCode, 'email' | 'role'>> = {
  APP_ACCESS_MEMBER: 'email',
  APP_ACCESS_EXISTS: 'email',
  MAIL_BOUNCED: 'email',
  APP_ROLE_UNKNOWN: 'role',
}

/** "Dar acesso": the e-mail, and the role among the published version's when it declares any. */
function GiveAccess({ companyId, projectId, roles }: Scope & { roles: Roles }) {
  const { t } = useTranslation('projects')
  const send = useMutation(sendAppInvitation)
  return (
    <div className="flex w-full max-w-column flex-col gap-lg">
      <InviteFields
        schema={inviteToApp.input.body}
        defaults={{ email: '', role: roles[0]?.name ?? null }}
        options={roles.map((role) => ({ value: role.name, label: role.label }))}
        fieldOf={FIELD_OF}
        send={async (values, attemptKey) =>
          (await send.mutateAsync({ params: { companyId, projectId }, body: values, attemptKey }))
            .invitation
        }
        idle={t('access.grant')}
      />
    </div>
  )
}

/** A member of the company goes on the list by the choice of their name, with no e-mail sent. */
function AddMember(props: Scope & { roles: Roles; members: AppAccessList['mayAddMembers'] }) {
  const { t } = useTranslation('projects')
  const { companyId, projectId, roles, members } = props
  const send = useMutation(sendAppRole)
  const [person, setPerson] = useState<PersonId | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const role = picked ?? roles[0]?.name ?? null
  const personId = useId()
  const roleId = useId()
  const refusal = send.isError && <ChangedNotice error={send.error} onSee={send.reset} />
  // Someone else may have put the last one on the app: the form goes, what it was told stays.
  if (members.length === 0) return refusal && <div className="w-full max-w-column">{refusal}</div>
  return (
    <form
      className="flex w-full max-w-column flex-col gap-lg"
      onSubmit={(event) => {
        event.preventDefault()
        if (person === null) return
        // A member of this list is not on the app's: that is what the form showed.
        const changes = changesBetween<StateOf<typeof changeAppAccess>>(
          { access: null },
          { access: { role, everyRole: false } },
        )
        if (changes === undefined) return
        send.mutate(
          { params: { companyId, projectId, personId: person }, body: changes },
          { onSuccess: () => setPerson(null) },
        )
      }}
    >
      <Field>
        <FieldLabel htmlFor={personId}>{t('person')}</FieldLabel>
        <PersonSelect
          id={personId}
          people={members}
          value={person}
          onChange={setPerson}
          className="w-full"
        />
      </Field>
      {roles.length > 0 && (
        <Field>
          <FieldLabel htmlFor={roleId}>{t('role')}</FieldLabel>
          <RoleSelect id={roleId} roles={roles} value={role} onPick={setPicked} disabled={false} />
        </Field>
      )}
      <Button type="submit" disabled={person === null || send.isPending}>
        {t('access.grant')}
      </Button>
      {refusal}
    </form>
  )
}

function Loading() {
  const { t } = useTranslation('projects')
  return (
    <div className="flex flex-col gap-md">
      <span className="sr-only" role="status">
        {t('access.loading')}
      </span>
      <Skeleton className="h-12" />
      <Skeleton className="h-12" />
    </div>
  )
}

/** Quem usa o app: the people on the app's list with their role, the open invitations and the form. */
export function Access(scope: Scope) {
  const { t } = useTranslation('projects')
  const read = useQuery(appAccessQuery(scope.companyId, scope.projectId))
  const list = read.data
  const refused = useRefusedChanges(list?.people)
  if (read.error instanceof HubFailure && read.error.code === 'NOT_FOUND') return <NotFound />
  return (
    <section className="mx-auto flex w-full max-w-page flex-col gap-lg">
      <SectionTitle>{t('whoUsesApp')}</SectionTitle>
      {read.isPending && <Loading />}
      {read.isError && (
        <ReadFailure text={sentenceOf(read.error)} onRetry={() => void read.refetch()} />
      )}
      {list !== undefined && (
        <>
          {refused.withoutRow.map(([personId, error]) => (
            <ChangedNotice
              key={personId}
              error={error}
              onSee={() => refused.keep(personId, null)}
            />
          ))}
          <FramedTable aria-label={t('whoUsesApp')} columns={COLUMNS}>
            <TableBody>
              {list.people.map((person) => (
                <PersonRow
                  key={person.personId}
                  {...scope}
                  person={person}
                  list={list}
                  refused={refused.of(person.personId)}
                  onRefused={(error) => refused.keep(person.personId, error)}
                />
              ))}
              {list.invitations.map((invitation) => (
                <InvitationRow key={invitation.id} {...scope} invitation={invitation} list={list} />
              ))}
            </TableBody>
          </FramedTable>
          {list.published ? (
            <div className="flex flex-col gap-2xl lg:flex-row lg:items-start">
              <AddMember {...scope} roles={list.roles} members={list.mayAddMembers} />
              <GiveAccess {...scope} roles={list.roles} />
            </div>
          ) : (
            <p className="text-text-2">{t('access.publishFirst')}</p>
          )}
        </>
      )}
    </section>
  )
}
