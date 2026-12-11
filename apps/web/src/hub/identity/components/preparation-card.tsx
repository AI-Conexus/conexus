import type { CompanyId } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { CheckIcon, CircleIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { Card } from '../../../components/ui/card.tsx'
import { cn } from '../../../platform/cn.ts'
import { i18n } from '../../../platform/i18n.ts'
import { everyMemberQuery, libraryInvitationsQuery } from '../api/queries.ts'
import { preparationOf, teamDone } from '../utils/preparation.ts'

export const NO_SHARED_ACCOUNT = i18n.t('identity:preparation.noSharedAccount')

/** The company's people and its first page of invitations, once both are read. */
function useTeamReads(companyId: CompanyId) {
  const members = useQuery(everyMemberQuery(companyId))
  const invitations = useQuery(libraryInvitationsQuery(companyId))
  if (members.data === undefined || invitations.data === undefined) return undefined
  return { members: members.data, invitations: invitations.data }
}

/** Whether the company has a team yet, or undefined while its reads load. */
export function useTeamDone(companyId: CompanyId): boolean | undefined {
  const team = useTeamReads(companyId)
  return team && teamDone(team)
}

function Step({ done, label }: { done: boolean; label: string }) {
  const Icon = done ? CheckIcon : CircleIcon
  return (
    <li className="flex items-center gap-xs text-label text-text-2">
      <Icon aria-hidden="true" className={done ? 'size-4 text-success' : 'size-3.5'} />
      {i18n.t('identity:preparation.step', {
        label,
        state: i18n.t(done ? 'identity:preparation.done' : 'identity:preparation.missing'),
      })}
    </li>
  )
}

/**
 * "Termine de preparar a empresa", on Início for an owner or an administrator while the company has
 * no model account of its own or no team (web W33). "Continuar" opens the section that is missing.
 * While its reads load or if one fails, it is not shown.
 */
export function PreparationCard(props: { companyId: CompanyId; companyAccounts: number }) {
  const { t } = useTranslation('identity')
  const { companyId } = props
  const team = useTeamReads(companyId)
  if (team === undefined) return null
  const done = preparationOf({ companyAccounts: props.companyAccounts, ...team })
  if (done.modelAccount && done.team) return null
  const missing = done.modelAccount
    ? ('/companies/$companyId/settings/people' as const)
    : ('/companies/$companyId/settings/model-accounts' as const)
  return (
    <Card
      role="region"
      aria-label={t('preparation.title')}
      className="flex-row flex-wrap items-center justify-between gap-md bg-transparent px-lg py-sm max-md:py-md"
    >
      <div className="flex flex-col gap-xs">
        <div className="flex flex-col gap-sm lg:flex-row lg:items-center lg:gap-xl">
          <h2 className="font-semibold text-label">{t('preparation.title')}</h2>
          <ul className="flex flex-wrap gap-x-lg gap-y-xs">
            {/* Início opens only once the nickname is saved, so step 1 is always done here. */}
            <Step done label={t('preparation.company')} />
            <Step done={done.modelAccount} label={t('preparation.modelAccount')} />
            <Step done={done.team} label={t('preparation.inviteTeam')} />
          </ul>
        </div>
        {/* A person's own account does not count (W33): whoever linked one can talk all the same. */}
        {done.modelAccount ? null : <p className="text-label text-text-2">{NO_SHARED_ACCOUNT}</p>}
      </div>
      <Link
        to={missing}
        params={{ companyId }}
        className={cn(
          buttonVariants({ variant: 'ghost' }),
          'max-md:border-line max-md:bg-surface max-md:text-text',
        )}
      >
        {t('continue')}
      </Link>
    </Card>
  )
}
