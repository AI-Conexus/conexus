import type { CompanyId } from '@conexus/contracts'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { TeamSwitcher } from '../../../components/team-switcher.tsx'
import { DropdownMenuLinkItem } from '../../../components/ui/dropdown-menu.tsx'
import { companyQuery } from '../api/queries.ts'
import { useCompanies } from '../hooks/use-companies.ts'

/**
 * The company under the mark, on the rail: its plate, and the person's other companies to switch
 * to, the ones the Hub lists as open to them (web W30). Alone in one company, only its plate.
 */
export function CompanySwitcher({ current }: { current: CompanyId }) {
  const { t } = useTranslation('identity')
  const { company } = useSuspenseQuery(companyQuery(current)).data
  const { data } = useCompanies()
  const others = data?.companies.filter((row) => row.company.id !== current) ?? []
  return (
    <TeamSwitcher
      label={t('switcher.switch', { name: company.name })}
      current={{ name: company.name }}
      heading={t('switcher.yours')}
    >
      {others.length === 0
        ? undefined
        : data?.companies.map((row) => (
            <DropdownMenuLinkItem
              key={row.company.id}
              render={<Link to="/companies/$companyId" params={{ companyId: row.company.id }} />}
            >
              <span className="truncate">{row.company.name}</span>
            </DropdownMenuLinkItem>
          ))}
    </TeamSwitcher>
  )
}
