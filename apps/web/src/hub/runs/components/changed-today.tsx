import type { CompanyId, CompanyNickname, DataRun, TreatedTable } from '@conexus/contracts'
import { countedAs } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  ChevronRightIcon,
  CircleCheckIcon,
  CircleIcon,
  GitPullRequestIcon,
  TriangleAlertIcon,
} from 'lucide-react'
import type { ReactElement } from 'react'
import { useTranslation } from 'react-i18next'
import { ReadFailure } from '../../../components/states.tsx'
import { clockOf } from '../../../platform/dates.ts'
import { sentenceOf } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { sqlNameOf } from '../../../platform/lake-folders.ts'
import { dataRunsQuery, today } from '../api/queries.ts'
import { idOf, pillOf, startOf, writtenOf } from '../utils/run-sentences.ts'

/** The most lines "O que mudou hoje" shows. The card says 10 and the approved capture 6: the founder's word is pending. */
const CHANGED_TODAY_MAX = 6

type Gold = Extract<TreatedTable, { layer: 'gold' }>

type Change = Readonly<{
  key: string
  at: string
  icon: ReactElement
  text: string
  link: ReactElement
}>

function sentenceOfRun(run: DataRun): string {
  const counted = countedAs(run)
  const rows = writtenOf(run) ?? 0
  if (run.kind === 'copy') {
    const { name } = run.connection
    if (counted === 'failed') return i18n.t('runs:changed.copyFailed', { name })
    if (counted === 'ok') return i18n.t('runs:changed.copied', { name, count: rows })
    return i18n.t('runs:changed.other', { name, state: pillOf(run).text })
  }
  const name = run.models.map((model) => sqlNameOf(model.layer, model.name)).join(', ')
  const held = run.models.every((model) => model.result.status !== 'FAILED')
  if (counted === 'failed') {
    return held && run.models.length > 0
      ? i18n.t('runs:changed.held', { name })
      : i18n.t('runs:changed.treatmentFailed', { name: name || i18n.t('runs:treatment') })
  }
  if (counted === 'ok') return i18n.t('runs:changed.built', { name, count: rows })
  return i18n.t('runs:changed.other', {
    name: name || i18n.t('runs:treatment'),
    state: pillOf(run).text,
  })
}

function iconOfRun(run: DataRun): ReactElement {
  const counted = countedAs(run)
  if (counted === 'ok')
    return <CircleCheckIcon aria-hidden="true" className="size-4 text-success-text" />
  if (counted === 'failed')
    return <TriangleAlertIcon aria-hidden="true" className="size-4 text-danger-text" />
  return <CircleIcon aria-hidden="true" className="size-4 text-text-2" />
}

/** The day's runs and the proposals made today, newest first, at most `CHANGED_TODAY_MAX`. */
function changesOf(
  company: CompanyNickname,
  runs: readonly DataRun[],
  proposals: readonly Gold[],
): readonly Change[] {
  // The link's press area is its whole row; its focus outline is drawn on itself.
  const open =
    'flex rounded-control p-xs text-text-2 after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-accent'
  const ofRuns = runs.map((run) => ({
    key: idOf(run),
    at: startOf(run),
    icon: iconOfRun(run),
    text: sentenceOfRun(run),
    link: (
      <Link
        from="/$company"
        to="/$company/data/runs"
        params={{ company }}
        search={{ run: idOf(run) }}
        className={open}
      >
        <span className="sr-only">{i18n.t('runs:changed.open')}</span>
        <ChevronRightIcon aria-hidden="true" className="size-4" />
      </Link>
    ),
  }))
  const day = today()
  const ofProposals = proposals.flatMap((model) => {
    const { proposal } = model
    if (proposal === null || today(new Date(proposal.proposedAt)) !== day) return []
    return [
      {
        key: model.id,
        at: proposal.proposedAt,
        icon: <GitPullRequestIcon aria-hidden="true" className="size-4 text-warning" />,
        text: i18n.t('runs:changed.proposal', {
          by: proposal.proposedBy,
          version: proposal.number,
          name: sqlNameOf('gold', model.name),
        }),
        link: (
          <Link
            from="/$company"
            to="/$company/data/treatments/$name/proposal"
            params={{ company, name: model.name }}
            className={open}
          >
            <span className="sr-only">{i18n.t('runs:changed.openProposal')}</span>
            <ChevronRightIcon aria-hidden="true" className="size-4" />
          </Link>
        ),
      },
    ]
  })
  return [...ofRuns, ...ofProposals]
    .toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, CHANGED_TODAY_MAX)
}

/** The Catálogo's "O que mudou hoje" (card #2183, criterion 9); absent on a day with nothing. */
export function ChangedToday(props: {
  companyId: CompanyId
  company: CompanyNickname
  proposals: readonly Gold[]
}) {
  const { t } = useTranslation('runs')
  const read = useQuery(dataRunsQuery(props.companyId))
  const changes = changesOf(props.company, read.data?.runs ?? [], props.proposals)
  // Runs not read are not a day with nothing.
  const unread = read.data === undefined && read.isError
  if (changes.length === 0 && !unread) return null
  return (
    <section className="flex min-w-0 flex-col gap-sm" aria-labelledby="catalog-changed">
      <h2 id="catalog-changed" className="text-label font-semibold">
        {t('changed.title')}
      </h2>
      {unread && <ReadFailure text={sentenceOf(read.error)} onRetry={() => void read.refetch()} />}
      <ul className="flex min-w-0 flex-col rounded-card bg-raised p-xs shadow-1">
        {changes.map((change) => (
          <li
            key={change.key}
            className="relative flex min-h-row items-center gap-md rounded-card px-md py-sm hover:bg-surface-3"
          >
            <span className="shrink-0 text-label text-text-2">{clockOf(change.at)}</span>
            {change.icon}
            <span className="min-w-0 flex-1 basis-32 text-label wrap-anywhere">{change.text}</span>
            <span className="shrink-0">{change.link}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
