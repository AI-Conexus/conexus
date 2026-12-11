import type { CompanyId, LakeFolder, LakeLayer, LakeTableName } from '@conexus/hub-api'
import { Link } from '@tanstack/react-router'
import { i18n } from '../platform/i18n.ts'
import { Button, buttonVariants } from './ui/button.tsx'

/**
 * "Acessos" on a layer's, a folder's or a table's page: Settings › Acessos at that place, the layer by
 * the lake's word. For who may not give access it stays in view, turned off, and the page says who can.
 */
export function AccessLink(props: {
  /** Whether the person gives access to data (`may.manageDataGrants`). */
  may: boolean
  companyId: CompanyId
  layer: LakeLayer
  folder?: LakeFolder | null
  table?: LakeTableName
}) {
  const { companyId, layer, folder, table } = props
  if (!props.may) return <Button disabled>{i18n.t('copies:access')}</Button>
  return (
    <Link
      to="/companies/$companyId/settings/access"
      params={{ companyId }}
      search={{
        tab: 'resource',
        layer,
        ...(folder !== undefined && folder !== null && { folder }),
        ...(table !== undefined && { table }),
      }}
      className={buttonVariants()}
    >
      {i18n.t('copies:access')}
    </Link>
  )
}
