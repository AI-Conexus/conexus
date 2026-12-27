import type {
  Connection,
  ConnectorEntry,
  LakeInterval,
  LakeTablesOfConnection,
} from '@conexus/contracts'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { SeenNotice } from '../../../components/changed-notice.tsx'
import { SectionTitle } from '../../../components/list.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { DialogBody, DialogFooter } from '../../../components/ui/dialog.tsx'
import { Field, FieldLabel } from '../../../components/ui/field.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { Spinner } from '../../../components/ui/spinner.tsx'
import { textOf } from '../../../platform/i18n.ts'
import type { Picks } from '../utils/lake-pick.ts'
import { isFuture, limitedCount, nameOf, prefixOf } from '../utils/lake-pick.ts'
import { intervalText, notServedText } from '../utils/lake-run-sentences.ts'
import { markedText, reviewSinceText, startedText } from '../utils/lake-sentences.ts'
import type { Stage } from '../utils/link-flow.ts'
import { IntervalField } from './interval-field.tsx'
import { LakePicker } from './lake-picker.tsx'
import { SinceField } from './since-field.tsx'

type Lake = LakeTablesOfConnection

/** The two lines the window shows while the Hub tests the keys and then reads what the system offers. */
export function TestingStep(props: {
  phase: 'TEST' | 'READ'
  system: string
  onClose: () => void
}) {
  const { t } = useTranslation('connectors')
  const line = props.phase === 'TEST' ? t('testing') : t('pick.reading', { name: props.system })
  return (
    <>
      <DialogBody>
        <p role="status" className="flex max-w-message items-center gap-md">
          <Spinner label={line} />
          <span>{line}</span>
        </p>
      </DialogBody>
      <DialogFooter>
        <div className="flex flex-wrap gap-md">
          <Button onClick={props.onClose}>{t('cancel')}</Button>
        </div>
      </DialogFooter>
    </>
  )
}

/** "O que copiar": the tables by subject, the prefix they share, and what the date does to them. */
export function ChooseStep(props: {
  entry: ConnectorEntry
  lake: Lake
  picks: Picks
  since: string
  /** Set when the window opened here, from the section: the date was not asked at the access. */
  askSince: boolean
  refusal: string | null
  onPicks: (picks: Picks) => void
  onSince: (since: string) => void
  onNext: () => void
  onBack: (() => void) | null
}) {
  const { t } = useTranslation('connectors')
  const { lake, picks, since } = props
  const count = picks.marked.size
  const limited = limitedCount(lake.tables, picks, since)
  return (
    <>
      <DialogBody>
        <div className="flex min-w-0 flex-col gap-lg">
          {props.askSince && <SinceField value={since} onChange={props.onSince} />}
          <Field className="sm:max-w-column">
            <FieldLabel htmlFor="lake-prefix">{t('pick.prefix')}</FieldLabel>
            <Input
              id="lake-prefix"
              className="font-mono text-base md:text-fact"
              value={prefixOf(props.entry.id)}
              readOnly
            />
            <p className="text-text-2">{t('pick.prefixHelp')}</p>
          </Field>
          <LakePicker
            all={lake.tables}
            entry={props.entry}
            tables={lake.tables}
            uncopyable={lake.uncopyable}
            picks={picks}
            refusal={props.refusal}
            search
            onPicks={props.onPicks}
          />
        </div>
      </DialogBody>
      <DialogFooter>
        <p className="text-text-2 tabular-nums">
          {count === 0 ? t('pick.one') : markedText(count, limited)}
        </p>
        {props.refusal !== null && <Alert tone="danger">{props.refusal}</Alert>}
        <div className="flex flex-wrap gap-md">
          <Button
            variant="primary"
            disabled={count === 0 || isFuture(since)}
            onClick={props.onNext}
          >
            {t('continue')}
          </Button>
          {props.onBack && <Button onClick={props.onBack}>{t('back')}</Button>}
        </div>
      </DialogFooter>
    </>
  )
}

/** "Quando copiar": how often, and the review of what will be linked, with the name each table gets. */
export function WhenStep(props: {
  entry: ConnectorEntry
  lake: Lake
  picks: Picks
  since: string
  interval: LakeInterval
  saving: boolean
  error: string | null
  /** `error` is the refusal because someone else set this copy first; `null` otherwise. */
  refusal: { error: unknown; onSee: () => void }
  onInterval: (interval: LakeInterval) => void
  onLink: () => void
  onBack: () => void
}) {
  const { t } = useTranslation('connectors')
  const { lake, picks } = props
  const marked = lake.tables.filter((one) => picks.marked.has(one.source))
  const prefix = prefixOf(props.entry.id)
  return (
    <>
      <DialogBody>
        <div className="flex max-w-message flex-col gap-xl">
          <IntervalField value={props.interval} onChange={props.onInterval}>
            <p className="text-text-2">
              {props.interval === 'MANUAL'
                ? t('when.manualHelp')
                : t('when.every', { interval: intervalText(props.interval) })}
            </p>
          </IntervalField>
          {props.interval !== 'MANUAL' && <p className="text-text-2">{t('when.weeklyHelp')}</p>}
          <section aria-label={t('when.review')} className="flex flex-col gap-sm">
            <SectionTitle>{t('when.review')}</SectionTitle>
            <ul className="flex flex-col">
              {marked.map((table) => (
                <li
                  key={table.source}
                  className="flex flex-col gap-xs border-b border-line py-sm first:border-t sm:flex-row sm:items-baseline sm:justify-between"
                >
                  <span className="font-medium">{textOf(table.label)}</span>
                  <span className="font-mono text-fact">{nameOf(prefix, table, picks)}</span>
                </li>
              ))}
            </ul>
            <p className="text-text-2 tabular-nums">{reviewSinceText(props.since)}</p>
          </section>
        </div>
      </DialogBody>
      <DialogFooter>
        {props.refusal.error !== null && <SeenNotice {...props.refusal} />}
        {props.error !== null && <Alert tone="danger">{props.error}</Alert>}
        <div className="flex flex-wrap gap-md">
          <Button variant="primary" disabled={props.saving} onClick={props.onLink}>
            {props.saving ? t('linking') : t('when.linkAndCopy')}
          </Button>
          <Button disabled={props.saving} onClick={props.onBack}>
            {t('back')}
          </Button>
        </div>
      </DialogFooter>
    </>
  )
}

/** "Ligado": the first load began, or the connection is linked and there is nothing here to copy. */
export function LinkedStep(props: {
  /** The new connection's address. */
  slug: Connection['slug'] | undefined
  system: string
  stage: Extract<Stage, { step: 'LINKED' }>
  onClose: () => void
}) {
  const { t } = useTranslation('connectors')
  const { stage } = props
  return (
    <>
      <DialogBody>
        <div role="status" className="flex max-w-message flex-col gap-md">
          <p className="font-medium">
            {stage.outcome === 'STARTED' ? t('started.title') : t('working')}
          </p>
          {stage.outcome === 'STARTED' && (
            <p className="text-text-2">{startedText(stage.tables, props.system)}</p>
          )}
          {stage.outcome === 'NOT_ALLOWED' && <p className="text-text-2">{t('askCopyManager')}</p>}
          {stage.outcome === 'NOT_SERVED' && (
            <p className="text-text-2">{notServedText(stage.reason)}</p>
          )}
        </div>
      </DialogBody>
      <DialogFooter>
        <div className="flex flex-wrap gap-md">
          {stage.outcome === 'STARTED' && props.slug !== undefined && (
            <Button
              variant="primary"
              render={
                <Link
                  from="/$company"
                  to="/$company/data/sources/$connection"
                  params={{ connection: props.slug }}
                />
              }
              onClick={props.onClose}
            >
              {t('started.seeInData')}
            </Button>
          )}
          <Button
            variant={stage.outcome === 'STARTED' ? 'default' : 'primary'}
            onClick={props.onClose}
          >
            {t('close')}
          </Button>
        </div>
      </DialogFooter>
    </>
  )
}
