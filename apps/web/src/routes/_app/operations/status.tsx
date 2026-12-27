import { createFileRoute } from '@tanstack/react-router'
import { StatusPage } from '../../../features/status/components/status-page.tsx'
import { i18n } from '../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/operations/status')({
  staticData: { place: i18n.t('operations:hubStatus') },
  component: StatusPage,
})
