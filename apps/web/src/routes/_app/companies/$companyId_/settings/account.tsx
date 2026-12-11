import { createFileRoute } from '@tanstack/react-router'
import { UserRoundIcon } from 'lucide-react'
import { MyProfile } from '../../../../../hub/identity/components/member-profile.tsx'
import { MyAccount } from '../../../../../hub/identity/components/my-account.tsx'
import { i18n } from '../../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/companies/$companyId_/settings/account')({
  staticData: {
    section: {
      group: 'you',
      label: i18n.t('identity:account.title'),
      icon: UserRoundIcon,
      summary: i18n.t('identity:account.text'),
      order: 10,
      keywords: ['nome', 'e-mail', 'cargo', i18n.t('identity:account.keywordDepartment')],
    },
  },
  component: Account,
})

function Account() {
  return (
    <div className="flex flex-col gap-2xl">
      <MyAccount />
      <MyProfile />
    </div>
  )
}
