import type { CompanyId, Role, TeamId } from '@conexus/contracts'
import { createInvitation, FIXED_ROLES } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SectionTitle } from '../../../components/list.tsx'
import { roleLabel } from '../../../platform/role-label.ts'
import { inviteThroughLibrary, inviteToCompany } from '../api/queries.ts'
import { InviteFields } from './invite-fields.tsx'
import { TeamField } from './team-field.tsx'

const OPERATOR_FIELD_OF = {
  MEMBER_EXISTS: 'email',
  MAIL_BOUNCED: 'email',
  INVITATION_ROLE_REFUSED: 'role',
} as const

const LIBRARY_FIELD_OF = {
  USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION: 'email',
  YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE: 'role',
} as const

const BODY = createInvitation.input.body.omit({ replaces: true })

/**
 * "Convidar pessoa": the roles on offer are the ones the Hub says this person may invite as. A
 * member invites through the library's endpoint; the Central, which is no member, through the Hub's.
 */
export function InviteForm(props: {
  companyId: CompanyId
  roles: readonly Role[]
  door?: 'LIBRARY' | 'OPERATOR'
}) {
  const { t } = useTranslation('identity')
  const { companyId, roles } = props
  const operator = props.door === 'OPERATOR'
  const viaHub = useMutation(inviteToCompany)
  const viaLibrary = useMutation(inviteThroughLibrary)
  const [teamIds, setTeamIds] = useState<TeamId[]>([])
  return (
    <section className="flex w-full max-w-column flex-col gap-lg">
      <SectionTitle>{t('invite.person')}</SectionTitle>
      <InviteFields
        schema={BODY}
        // `FIXED_ROLES` runs from the most to the least privileged; the form starts on the least offered.
        defaults={{
          email: '',
          role: FIXED_ROLES.findLast((role) => roles.includes(role)),
        }}
        options={roles.map((role) => ({ value: role, label: roleLabel(role) }))}
        fieldOf={operator ? OPERATOR_FIELD_OF : LIBRARY_FIELD_OF}
        send={async (values, attemptKey) => {
          if (operator) {
            const made = await viaHub.mutateAsync({
              params: { companyId },
              body: values,
              attemptKey,
            })
            return made.invitation
          }
          const groups = teamIds.length > 0 ? { teamId: teamIds } : {}
          await viaLibrary.mutateAsync({ companyId, ...values, ...groups })
          setTeamIds([])
          return values
        }}
        idle={t('invite.send')}
      >
        {!operator && <TeamField companyId={companyId} chosen={teamIds} onChange={setTeamIds} />}
      </InviteFields>
    </section>
  )
}
