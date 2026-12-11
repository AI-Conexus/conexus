import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { companyQuery } from '../api/queries.ts'
import { InviteForm } from './invite-form.tsx'
import { useTeamDone } from './preparation-card.tsx'

const route = getRouteApi('/_app/companies/$companyId_/welcome/team')

/**
 * Step 3, "Convide sua equipe": the invitation form with its refusals; "Fazer depois" moves on,
 * and once the company has a team the step says "Continuar" instead, beside the form's own primary
 * button.
 */
export function WelcomeTeam() {
  const { t } = useTranslation('identity')
  const { companyId } = route.useParams()
  const { mayInviteAs } = useSuspenseQuery(companyQuery(companyId)).data
  const invited = useTeamDone(companyId) === true
  return (
    <div className="flex flex-col gap-lg">
      <InviteForm companyId={companyId} roles={mayInviteAs} door="LIBRARY" />
      <div className="flex justify-end">
        <Link
          to="/companies/$companyId"
          params={{ companyId }}
          className={buttonVariants({ variant: invited ? 'default' : 'ghost' })}
        >
          {invited ? t('continue') : t('welcomeTeam.later')}
        </Link>
      </div>
    </div>
  )
}
