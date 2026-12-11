import { Link } from '@tanstack/react-router'
import { BuildingIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { TeamSwitcher } from '../../../components/team-switcher.tsx'
import { DropdownMenuLinkItem } from '../../../components/ui/dropdown-menu.tsx'
import { useCompanies } from '../../identity/hooks/use-companies.ts'

/**
 * The Central's plate on the rail, in the company's place (web W30), named "Central. Ir para uma
 * empresa": the operator's own companies, when they have any; without them, the plate alone.
 */
export function CentralHeader() {
  const { t } = useTranslation('operations')
  const { data } = useCompanies()
  const companies = data?.companies ?? []
  return (
    <TeamSwitcher
      label={t('header.goToCompanyLabel')}
      current={{ name: t('central'), icon: BuildingIcon }}
      heading={t('header.goToCompany')}
    >
      {companies.length === 0
        ? undefined
        : companies.map((row) => (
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
