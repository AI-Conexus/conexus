import type { LakeFolder, LakeLayer, LakeTableName } from '@conexus/contracts'
import { Link } from '@tanstack/react-router'
import { ShieldCheckIcon } from 'lucide-react'
import { i18n } from '../platform/i18n.ts'
import { Button, buttonVariants } from './ui/button.tsx'

/**
 * "Acessos" on a layer's, a folder's or a table's page: Settings › Acessos at that place, the layer by
 * the lake's word. For who may not give access it stays in view, turned off, and the page says who can.
 */
export function AccessLink(props: {
  /** Whether the person gives access to data (`may.manageDataGrants`). */
  may: boolean
  layer: LakeLayer
  folder?: LakeFolder | null
  table?: LakeTableName
  /** Under `md` it is its icon alone, named for a reader, as the button's `phoneIcon` draws it. */
  phoneIcon?: true
}) {
  const { layer, folder, table, phoneIcon = false } = props
  const label = i18n.t('copies:access')
  const contents = phoneIcon ? (
    <>
      <ShieldCheckIcon className="md:hidden" aria-hidden="true" />
      <span className="max-md:hidden">{label}</span>
    </>
  ) : (
    label
  )
  const name = phoneIcon ? label : undefined
  if (!props.may) {
    return (
      <Button disabled phoneIcon={phoneIcon} aria-label={name}>
        {contents}
      </Button>
    )
  }
  return (
    <Link
      from="/$company"
      to="/$company/settings/access"
      search={{
        tab: 'resource',
        layer,
        ...(folder !== undefined && folder !== null && { folder }),
        ...(table !== undefined && { table }),
      }}
      className={buttonVariants({ phoneIcon })}
      aria-label={name}
    >
      {contents}
    </Link>
  )
}
