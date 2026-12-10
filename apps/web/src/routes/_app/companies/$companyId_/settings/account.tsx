import { createFileRoute } from '@tanstack/react-router'
import { UserRoundIcon } from 'lucide-react'
import { MyProfile } from '../../../../../hub/identity/components/member-profile.tsx'
import { MyAccount } from '../../../../../hub/identity/components/my-account.tsx'

export const Route = createFileRoute('/_app/companies/$companyId_/settings/account')({
  staticData: {
    section: {
      group: 'you',
      label: 'Minha conta',
      icon: UserRoundIcon,
      summary: 'Seu nome, seu e-mail, seu cargo e sua área.',
      order: 10,
      keywords: ['nome', 'e-mail', 'cargo', 'área'],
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
