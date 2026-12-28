import { LabComparisonId } from '@conexus/contracts'
import { createFileRoute } from '@tanstack/react-router'
import { comparisonQuery } from '../../../../features/lab/api/queries.ts'
import { ComparisonPage } from '../../../../features/lab/components/comparison-page.tsx'
import { idOrNotFound, readOrNotFound } from '../../../../lib/hub.ts'
import { i18n } from '../../../../lib/i18n.ts'

export const Route = createFileRoute('/_app/operations/lab/$comparisonId')({
  staticData: { place: i18n.t('lab:comparisonTitle') },
  loader: ({ context, params }) =>
    readOrNotFound(
      context.queryClient.query(
        comparisonQuery(idOrNotFound(LabComparisonId, params.comparisonId)),
      ),
    ),
  component: function Comparison() {
    const { comparisonId } = Route.useParams()
    return <ComparisonPage comparisonId={idOrNotFound(LabComparisonId, comparisonId)} />
  },
})
