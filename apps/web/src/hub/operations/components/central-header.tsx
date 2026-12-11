import { Link } from '@tanstack/react-router'
import { BuildingIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { SidebarSelector } from '../../../components/sidebar-selector.tsx'
import {
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
} from '../../../components/ui/dropdown-menu.tsx'
import { useCompanies } from '../../identity/hooks/use-companies.ts'

/**
 * The head of the Central's sidebar: its name, and "Ir para uma empresa" with the operator's own
 * companies, when they have any (web W29).
 */
export function CentralHeader() {
  const { t } = useTranslation('operations')
  const { data } = useCompanies()
  const hasCompanies = data !== undefined && data.companies.length > 0
  return (
    <SidebarSelector
      icon={<BuildingIcon />}
      title={t('central')}
      label={t('header.goToCompanyLabel')}
    >
      {hasCompanies ? (
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t('header.goToCompany')}</DropdownMenuLabel>
          {data.companies.map((row) => (
            <DropdownMenuLinkItem
              key={row.company.id}
              render={<Link to="/companies/$companyId" params={{ companyId: row.company.id }} />}
            >
              <span className="truncate">{row.company.name}</span>
            </DropdownMenuLinkItem>
          ))}
        </DropdownMenuGroup>
      ) : undefined}
    </SidebarSelector>
  )
}
