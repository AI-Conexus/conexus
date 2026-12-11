import type { CompanyId } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { catalogQuery } from '../api/queries.ts'

/** **Explorar** on a table's page, only when the person's catalog lists the table (`<area>.<name>`). */
export function ExploreLink(props: { companyId: CompanyId; table: string }) {
  const { companyId, table } = props
  const { t } = useTranslation('explorer')
  const catalog = useQuery(catalogQuery(companyId))
  const listed =
    catalog.data?.kind === 'CATALOG' && catalog.data.tables.some((one) => one.table === table)
  if (!listed) return null
  return (
    <Link
      to="/companies/$companyId/data/explorer"
      params={{ companyId }}
      search={{ table }}
      className={buttonVariants()}
    >
      {t('explore')}
    </Link>
  )
}
