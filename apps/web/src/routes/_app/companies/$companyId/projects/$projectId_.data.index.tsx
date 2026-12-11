import { createFileRoute } from '@tanstack/react-router'
import { i18n } from '../../../../../platform/i18n.ts'

// No table is open: on a computer, an empty space beside the list; on a phone, the list alone.
export const Route = createFileRoute('/_app/companies/$companyId/projects/$projectId_/data/')({
  staticData: { place: i18n.t('projects:rail.data') },
  component: () => null,
})
