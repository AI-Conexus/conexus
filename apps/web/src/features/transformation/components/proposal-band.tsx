import type { LakeTableName, VersionView } from '@conexus/contracts'
import { Link } from '@tanstack/react-router'
import { ChevronRightIcon, CircleAlertIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { LayerRing } from '../../../components/layer-glyph.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { dayMonthAndHour } from '../../../lib/dates.ts'
import { sqlNameOf } from '../../../lib/lake-folders.ts'

/** A proposal waiting for the yes, as one band that opens it: the table, the version, who and when. */
export function ProposalBand(props: {
  name: LakeTableName
  proposal: Pick<VersionView, 'number' | 'proposedBy' | 'proposedAt'>
}) {
  const { t } = useTranslation('treatment')
  const { name, proposal } = props
  return (
    <Link
      from="/$company"
      to="/$company/data/treatments/$name/proposal"
      params={{ name }}
      className="flex min-h-row flex-wrap items-center gap-md rounded-card bg-raised px-md py-sm shadow-1 hover:shadow-2"
    >
      <CircleAlertIcon aria-hidden="true" className="size-5 shrink-0 text-warning-text" />
      <span className="flex min-w-0 flex-1 basis-32 flex-col wrap-anywhere">
        <span className="flex items-center gap-xs font-mono text-fact font-semibold">
          <LayerRing layer="gold" />
          <span className="min-w-0 wrap-anywhere">{sqlNameOf('gold', name)}</span>
        </span>
        <span className="text-label text-text-2">
          {t('page.proposalBy', {
            number: proposal.number,
            name: proposal.proposedBy,
            when: dayMonthAndHour(proposal.proposedAt),
          })}
        </span>
      </span>
      <Badge tone="warning" className="shrink-0">
        {t('page.waitsApproval')}
      </Badge>
      <span className="flex shrink-0 items-center gap-xs text-label text-text-2">
        {t('page.seeProposal')}
        <ChevronRightIcon aria-hidden="true" className="size-4" />
      </span>
    </Link>
  )
}
