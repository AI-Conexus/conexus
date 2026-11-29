import type { CompanyId, Role } from '@conexus/hub-api'
import { createInvitation, FIXED_ROLES } from '@conexus/hub-api'
import { useMutation } from '@tanstack/react-query'
import { SectionTitle } from '../../ui/list.tsx'
import { InviteFields } from './invite-fields.tsx'
import { inviteThroughLibrary, inviteToCompany } from './queries.ts'
import { useRoleLabel } from './role-labels.tsx'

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
  const { companyId, roles } = props
  const operator = props.door === 'OPERATOR'
  const viaHub = useMutation(inviteToCompany)
  const viaLibrary = useMutation(inviteThroughLibrary)
  const roleLabel = useRoleLabel()
  return (
    <section className="flex w-full max-w-column flex-col gap-lg">
      <SectionTitle>Convidar pessoa</SectionTitle>
      <InviteFields
        schema={BODY}
        // `FIXED_ROLES` runs from the most to the least privileged; the form starts on the least offered.
        defaults={{
          email: '',
          role: FIXED_ROLES.findLast((fixed) => roles.some((offered) => offered === fixed)),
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
          await viaLibrary.mutateAsync({ companyId, ...values })
          return values
        }}
        idle="Enviar convite"
      />
    </section>
  )
}
