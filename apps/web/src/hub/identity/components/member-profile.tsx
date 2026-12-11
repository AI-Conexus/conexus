import type { CompanyId, Member } from '@conexus/hub-api'
import { useMutation, useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { useState } from 'react'
import { FormProvider } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import {
  Form,
  FormAlert,
  SubmitButton,
  setWriteError,
  TextField,
  useSchemaForm,
} from '../../../components/form.tsx'
import { SettingsSection } from '../../../components/settings-section.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { FieldGroup } from '../../../components/ui/field.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { HubFailure, unconfirmedText } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { everyMemberQuery, sessionQuery, writeMemberProfile } from '../api/queries.ts'
import { fieldsOf, ProfileFields, TOO_LONG } from '../utils/member-fields.ts'
import { ActionDialog, isGone } from './member-actions.tsx'

const route = getRouteApi('/_app/companies/$companyId_/settings/account')

const ID = 'job-profile'
const READ_FAILED = i18n.t('identity:profile.unreadable')
/** The permission to change roles lost while the dialog was open (U8, the card's amendment). */
const NOT_ALLOWED = i18n.t('identity:profile.onlyManagers')
const UNSAVED = unconfirmedText(
  i18n.t('identity:profile.unsavedWhat'),
  i18n.t('identity:profile.unsavedNext'),
)

/** The two fields of a member, drawn by the form that holds them. */
function Inputs() {
  const { t } = useTranslation('identity')
  return (
    <div className="grid gap-lg sm:grid-cols-2">
      <TextField
        name="jobTitle"
        label={t('profile.jobTitle')}
        type="text"
        autoComplete="organization-title"
        invalid={TOO_LONG}
      />
      <TextField
        name="department"
        label={t('profile.department')}
        type="text"
        autoComplete="off"
        invalid={TOO_LONG}
      />
    </div>
  )
}

/** The person's own fields and their button; a new text from the Hub mounts a new form, so it shows what stayed. */
function Editor({ companyId, mine }: { companyId: CompanyId; mine: Member }) {
  const { t } = useTranslation('identity')
  const send = useMutation(writeMemberProfile)
  const form = useSchemaForm(ProfileFields, fieldsOf(mine))
  async function submit(body: { jobTitle: string | null; department: string | null }) {
    try {
      await send.mutateAsync({ params: { companyId, personId: mine.personId }, body })
    } catch (error) {
      setWriteError(form, error, UNSAVED)
    }
  }
  return (
    <Form form={form} onSubmit={submit}>
      <Inputs />
      <FormAlert />
      <div>
        <SubmitButton idle={t('save')} pending={t('saving')} />
      </div>
    </Form>
  )
}

/** "Cargo e área" in Sua conta: the person writes their own job title and department for the Assistant. */
export function MyProfile() {
  const { t } = useTranslation('identity')
  const { companyId } = route.useParams()
  const session = useQuery(sessionQuery)
  const read = useQuery(everyMemberQuery(companyId))
  const me = session.data?.state === 'SIGNED_IN' ? session.data.person.id : undefined
  const mine = read.data?.find((one) => one.personId === me)
  return (
    <SettingsSection id={ID} title={t('profile.title')} description={t('profile.text')}>
      {read.isError ? (
        <ReadFailure text={READ_FAILED} onRetry={() => void read.refetch()} />
      ) : mine === undefined ? (
        <div role="status" aria-label={t('loading')} className="flex flex-col gap-sm">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="w-24" />
        </div>
      ) : (
        <Editor key={`${mine.jobTitle}|${mine.department}`} companyId={companyId} mine={mine} />
      )}
    </SettingsSection>
  )
}

/** Another member's job title and department, in a dialog: the person who may change roles writes them. */
export function EditProfile({ companyId, member }: { companyId: CompanyId; member: Member }) {
  const { t } = useTranslation('identity')
  const [open, setOpen] = useState(false)
  const send = useMutation(writeMemberProfile)
  const form = useSchemaForm(ProfileFields, fieldsOf(member))
  function changeOpen(next: boolean) {
    form.reset(fieldsOf(member))
    setOpen(next)
  }
  const confirm = form.handleSubmit((body) =>
    send.mutate(
      { params: { companyId, personId: member.personId }, body },
      { onSuccess: () => setOpen(false), onError: (error) => isGone(error) && setOpen(false) },
    ),
  )
  return (
    <ActionDialog
      open={open}
      onOpenChange={changeOpen}
      trigger={{
        label: t('profile.title'),
        name: t('profile.titleOf', { name: member.name }),
        danger: false,
      }}
      title={t('profile.dialogTitle', { name: member.name })}
      description={t('profile.dialogText')}
      confirm={{ label: t('save'), pending: t('saving') }}
      write={send}
      onConfirm={() => void confirm()}
      ownRefusal={(error) =>
        error instanceof HubFailure && error.code === 'NOT_IN_ROLE' ? NOT_ALLOWED : undefined
      }
    >
      <FormProvider {...form}>
        <FieldGroup>
          <Inputs />
        </FieldGroup>
      </FormProvider>
    </ActionDialog>
  )
}
