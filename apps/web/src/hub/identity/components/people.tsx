import type { CompanyId, Role } from '@conexus/hub-api'
import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SectionTitle } from '../../../components/list.tsx'
import { Pager } from '../../../components/pager.tsx'
import { Empty } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { FramedTable, TableBody, TableCell, TableRow } from '../../../components/ui/table.tsx'
import { keepsAttemptKey } from '../../../platform/attempt-key.ts'
import { dayAndHour } from '../../../platform/dates.ts'
import { sentenceOf } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { useIsMobile } from '../../../platform/use-mobile.ts'
import type { ListedRow } from '../api/queries.ts'
import {
  companyQuery,
  invitationsQuery,
  inviteThroughLibrary,
  inviteToCompany,
  libraryInvitationsQuery,
  membersQuery,
  renewCompanyInvitation,
  sessionQuery,
} from '../api/queries.ts'
import { profileLine } from '../utils/member-fields.ts'
import { AppUsers } from './app-users.tsx'
import { CancelInvitationForm } from './cancel-invitation-form.tsx'
import { InviteForm } from './invite-form.tsx'
import { MemberActions } from './member-actions.tsx'
import { EditProfile } from './member-profile.tsx'
import { RoleBadge } from './role-badge.tsx'

const route = getRouteApi('/_app/companies/$companyId_/settings/people')

function Lines(props: { main: string; under: string; note?: string | undefined; role: Role }) {
  const { main, under, note, role } = props
  const phone = useIsMobile()
  return (
    <span className="flex flex-col gap-xs">
      <span className="wrap-anywhere">{main}</span>
      <span className="wrap-anywhere text-label text-text-2">{under}</span>
      {note !== undefined && <span className="wrap-anywhere text-label">{note}</span>}
      {phone && <RoleBadge role={role} />}
    </span>
  )
}

const COLUMNS = [
  { name: i18n.t('identity:person') },
  { name: i18n.t('identity:role'), leavesOnPhone: true, width: 'lg:w-36' },
  { name: i18n.t('identity:actions'), width: 'lg:w-96' },
]

/** One list of the page as a table named by its section; on a phone the role moves under the name. The role and action columns have one width, so the two lists line up. */
function PeopleTable({ name, children }: { name: string; children: ReactNode }) {
  return (
    <FramedTable aria-label={name} columns={COLUMNS}>
      <TableBody>{children}</TableBody>
    </FramedTable>
  )
}

function Cells({
  name,
  under,
  note,
  role,
  children,
}: {
  name: string
  under: string
  note?: string | undefined
  role: Role
  children: ReactNode
}) {
  const phone = useIsMobile()
  return (
    <>
      <TableCell className="whitespace-normal px-sm">
        <Lines main={name} under={under} note={note} role={role} />
      </TableCell>
      {!phone && (
        <TableCell className="px-sm">
          <RoleBadge role={role} />
        </TableCell>
      )}
      <TableCell className="w-px px-sm">
        <span className="flex items-center justify-start gap-sm max-md:flex-col max-md:items-stretch lg:flex-wrap">
          {children}
        </span>
      </TableCell>
    </>
  )
}

/** The pages of the lists, kept in the address (web W18). */
export type PeoplePages = {
  members?: string | undefined
  invitations?: string | undefined
  apps?: string | undefined
}
type Company = { id: CompanyId; name: string }

function Members(props: {
  company: Company
  page: string | undefined
  door: 'LIBRARY' | 'OPERATOR'
}) {
  const { t } = useTranslation('identity')
  const { company, page, door } = props
  const { data } = useSuspenseQuery(membersQuery(company.id, page))
  const { data: session } = useSuspenseQuery(sessionQuery)
  const me = session.state === 'SIGNED_IN' ? session.person.id : undefined
  return (
    <section className="flex flex-col gap-lg">
      <SectionTitle>{t('people.title')}</SectionTitle>
      <PeopleTable name={t('people.title')}>
        {data.members.map((member) => (
          <TableRow key={member.personId}>
            <Cells
              name={member.name}
              under={member.email}
              note={profileLine(member)}
              role={member.role}
            >
              {member.mayEditProfile && <EditProfile companyId={company.id} member={member} />}
              <MemberActions
                companyId={company.id}
                companyName={company.name}
                member={member}
                self={member.personId === me}
                door={door}
              />
            </Cells>
          </TableRow>
        ))}
      </PeopleTable>
      <Pager next={data.next} param="members" page={page} list={t('people.title')} />
    </section>
  )
}

/** Under the invitation's row: the cancellation's confirmation, or the refusal of the last send. */
function InvitationNote(props: {
  companyId: CompanyId
  invitation: ListedRow
  canceling: boolean
  error: unknown
  onClose: () => void
}) {
  const phone = useIsMobile()
  if (!props.canceling && props.error === null) return null
  return (
    <TableRow>
      <TableCell colSpan={phone ? 2 : 3} className="whitespace-normal px-sm py-sm">
        {props.canceling && (
          <CancelInvitationForm
            companyId={props.companyId}
            invitation={props.invitation}
            onClose={props.onClose}
          />
        )}
        {props.error !== null && <Alert tone="danger">{sentenceOf(props.error)}</Alert>}
      </TableCell>
    </TableRow>
  )
}

function InvitationRow({ companyId, invitation }: { companyId: CompanyId; invitation: ListedRow }) {
  const { t } = useTranslation('identity')
  const send = useMutation(inviteToCompany)
  const renew = useMutation(renewCompanyInvitation)
  const again = useMutation(inviteThroughLibrary)
  const [canceling, setCanceling] = useState(false)
  const attemptKey = useRef<string | undefined>(undefined)
  const { revision } = invitation

  function inviteAgain() {
    if (revision === undefined) {
      again.mutate({
        companyId,
        email: invitation.email,
        role: invitation.role,
        resend: true,
      })
      return
    }
    const body = {
      email: invitation.email,
      role: invitation.role,
      replaces: { id: invitation.id, revision },
    }
    if (invitation.state === 'PENDING') {
      renew.mutate({
        params: { companyId, invitationId: invitation.id },
        body: { revision },
      })
      return
    }
    // The mutation owns the visible refusal; the key stays until the Hub settled an attempt.
    attemptKey.current ??= crypto.randomUUID()
    send.mutate(
      { params: { companyId }, body, attemptKey: attemptKey.current },
      {
        onSuccess: () => {
          attemptKey.current = undefined
        },
        onError: (error) => {
          if (!keepsAttemptKey(error)) attemptKey.current = undefined
        },
      },
    )
  }

  const busy = send.isPending || renew.isPending || again.isPending || canceling
  return (
    <>
      <TableRow>
        <Cells
          name={invitation.email}
          under={
            invitation.state === 'PENDING'
              ? t('people.expiresOn', { expiresAt: dayAndHour(invitation.expiresAt) })
              : t('people.expired')
          }
          role={invitation.role}
        >
          <Button
            size="sm"
            aria-label={t('people.resendTo', { email: invitation.email })}
            disabled={busy}
            onClick={inviteAgain}
          >
            {send.isPending || renew.isPending || again.isPending
              ? t('sending')
              : t('people.resend')}
          </Button>
          <Button
            size="sm"
            aria-label={t('people.cancelInviteTo', { email: invitation.email })}
            disabled={busy}
            onClick={() => setCanceling(true)}
          >
            {t('cancel')}
          </Button>
        </Cells>
      </TableRow>
      <InvitationNote
        companyId={companyId}
        invitation={invitation}
        canceling={canceling}
        error={send.error ?? renew.error ?? again.error}
        onClose={() => setCanceling(false)}
      />
    </>
  )
}

function InvitationRows(props: { companyId: CompanyId; invitations: readonly ListedRow[] }) {
  const { t } = useTranslation('identity')
  const { companyId, invitations } = props
  return invitations.length === 0 ? (
    <Empty>{t('people.noPending')}</Empty>
  ) : (
    <PeopleTable name={t('people.pending')}>
      {invitations.map((invitation) => (
        <InvitationRow key={invitation.id} companyId={companyId} invitation={invitation} />
      ))}
    </PeopleTable>
  )
}

/** The Central's list of a client's invitations, which the Hub pages. */
function OperatorInvitations({
  companyId,
  page,
}: {
  companyId: CompanyId
  page: string | undefined
}) {
  const { t } = useTranslation('identity')
  const { data } = useSuspenseQuery(invitationsQuery(companyId, page))
  return (
    <section className="flex flex-col gap-lg">
      <SectionTitle>{t('people.pending')}</SectionTitle>
      <InvitationRows companyId={companyId} invitations={data.invitations} />
      <Pager next={data.next} param="invitations" page={page} list={t('people.pending')} />
    </section>
  )
}

/** A member's list: the library gives every open invitation at once. */
function PendingInvitations({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('identity')
  const { data } = useSuspenseQuery(libraryInvitationsQuery(companyId))
  return (
    <section className="flex flex-col gap-lg">
      <SectionTitle>{t('people.pending')}</SectionTitle>
      <InvitationRows companyId={companyId} invitations={data} />
    </section>
  )
}

/**
 * A company's people, and for those the Hub lets invite, its open invitations and the form with the
 * roles on offer: the company's page and the Central's page of a client read it the same way.
 */
export function CompanyPeople(props: {
  company: Company
  pages: PeoplePages
  mayInviteAs: readonly Role[]
  /** The Central, which is no member, invites through the Hub; a member's page says LIBRARY. */
  door?: 'LIBRARY' | 'OPERATOR'
}) {
  const { company, pages, mayInviteAs } = props
  const door = props.door ?? 'OPERATOR'
  return (
    <>
      <Members company={company} page={pages.members} door={door} />
      {mayInviteAs.length > 0 && (
        <>
          {door === 'OPERATOR' ? (
            <OperatorInvitations companyId={company.id} page={pages.invitations} />
          ) : (
            <PendingInvitations companyId={company.id} />
          )}
          <InviteForm companyId={company.id} roles={mayInviteAs} door={door} />
        </>
      )}
    </>
  )
}

/** "Pessoas e convites": a member reads the people and is told who invites (design V29). */
export function People() {
  const { t } = useTranslation('identity')
  const { companyId } = route.useParams()
  const pages = route.useSearch()
  const { data } = useSuspenseQuery(companyQuery(companyId))
  return (
    <div className="flex flex-col gap-xl">
      {data.mayInviteAs.length === 0 && <p className="text-text-2">{t('people.adminOnly')}</p>}
      <CompanyPeople
        company={data.company}
        pages={pages}
        mayInviteAs={data.mayInviteAs}
        door="LIBRARY"
      />
      {data.may.manageCompanyAppAccess && (
        <AppUsers companyId={data.company.id} page={pages.apps} />
      )}
    </div>
  )
}
