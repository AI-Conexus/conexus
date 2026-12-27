import { createFileRoute, redirect } from '@tanstack/react-router'
import { i18n } from '../../../../lib/i18n.ts'
import { isMobile } from '../../../../lib/use-mobile.ts'

// On a wide screen the index is already in the sidebar, so Configurações opens the person's account;
// on a phone the frame shows the index itself (web W32).
export const Route = createFileRoute('/_app/$company/settings/')({
  staticData: { place: i18n.t('common:nav.settings') },
  beforeLoad: ({ params }) => {
    if (!isMobile()) {
      throw redirect({ to: '/$company/settings/account', params, replace: true })
    }
  },
})
