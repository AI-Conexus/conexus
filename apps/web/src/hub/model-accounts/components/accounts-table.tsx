import type { ReactNode } from 'react'
import { FramedTable } from '../../../components/ui/table.tsx'
import { i18n } from '../../../platform/i18n.ts'

const COLUMNS = [
  { name: i18n.t('model-accounts:table.order'), width: 'lg:w-14' },
  { name: i18n.t('model-accounts:table.account') },
  { name: i18n.t('model-accounts:table.state'), leavesOnPhone: true, width: 'lg:w-56' },
  { name: i18n.t('model-accounts:table.actions'), width: 'lg:w-32' },
]

/** The table of one owner's accounts: a body per provider, each its own queue (`Queue`). On a phone the state moves under the name. */
export function AccountsTable({ bare, children }: { bare: boolean; children: ReactNode }) {
  // With no account left the frame goes, and what a person still holds on a removed one stays.
  return (
    <div className={bare ? '*:shadow-none' : undefined}>
      <FramedTable columns={COLUMNS}>{children}</FramedTable>
    </div>
  )
}
