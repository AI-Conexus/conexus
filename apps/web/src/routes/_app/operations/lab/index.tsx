import { createFileRoute } from '@tanstack/react-router'
import { comparisonsQuery } from '../../../../features/lab/api/queries.ts'
import { ComparisonsPage } from '../../../../features/lab/components/comparisons-page.tsx'
import { i18n } from '../../../../lib/i18n.ts'

export const Route = createFileRoute('/_app/operations/lab/')({
  staticData: { place: i18n.t('lab:title') },
  loader: ({ context }) => context.queryClient.query(comparisonsQuery),
  component: ComparisonsPage,
})
