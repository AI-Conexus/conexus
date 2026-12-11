import { createFileRoute, redirect } from '@tanstack/react-router'
import { i18n } from '../../../../../platform/i18n.ts'
import { isMobile } from '../../../../../platform/use-mobile.ts'

// On a wide screen the index is already in the sidebar, so Configurações opens the person's account;
// on a phone the frame shows the index itself (web W32).
export const Route = createFileRoute('/_app/companies/$companyId_/settings/')({
  staticData: { place: i18n.t('common:nav.settings') },
  beforeLoad: ({ params }) => {
    if (!isMobile()) {
      throw redirect({ to: '/companies/$companyId/settings/account', params, replace: true })
    }
  },
})
