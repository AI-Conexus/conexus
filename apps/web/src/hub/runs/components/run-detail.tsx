import type { CompanyId, CompanyNickname, DataRun, DataTreatmentRun } from '@conexus/hub-api'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../../../components/page-header.tsx'
import { Alert, AlertBox } from '../../../components/ui/alert.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { Button, buttonVariants } from '../../../components/ui/button.tsx'
import { Card } from '../../../components/ui/card.tsx'
import { clockOf, count, lengthText } from '../../../platform/dates.ts'
import { sentenceOf } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { sqlNameOf } from '../../../platform/lake-folders.ts'
import { sendLakeRun } from '../../connectors/api/lake-queries.ts'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { ReconnectButton } from '../../connectors/components/link-dialog.tsx'
import { lakeAnswerText, stoppedRunText } from '../../connectors/utils/lake-run-sentences.ts'
import { useMay } from '../../connectors/utils/may.ts'
import { runText, runTopText } from '../../treatment/utils/run-sentences.ts'
import type { CopyRun } from '../utils/run-sentences.ts'
import {
  durationText,
  nameOf,
  pillOf,
  startOf,
  triggerText,
  writtenText,
} from '../utils/run-sentences.ts'
import type { RunFailure } from './run-log.tsx'
import { RunLog } from './run-log.tsx'
import { RunName } from './run-name.tsx'

const MIB = 1024

/** "41 MB" of "512 MB", as the task measured it. */
function memoryText(mib: number): string {
  return mib >= MIB ? `${count(mib / MIB)} GB` : `${count(mib)} MB`
}

function Stat(props: { label: string; children: ReactNode }) {
  return (
    <Card>
      <dt className="text-label text-text-2">{props.label}</dt>
      <dd className="min-w-0 wrap-anywhere">{props.children}</dd>
    </Card>
  )
}

function Machine({ run }: { run: CopyRun }) {
  const { t } = useTranslation('runs')
  const machine = run.run.outcome === 'RUNNING' ? null : run.run.machine
  return (
    <>
      <Stat label={t('detail.memory')}>
        {machine === null ? (
          t('detail.unmeasured')
        ) : (
          <>
            {memoryText(machine.peak.memoryMib)}
            <span className="ml-xs text-label text-text-2">
              {t('detail.of', { total: memoryText(machine.allocated.memoryMib) })}
            </span>
          </>
        )}
      </Stat>
      <Stat label={t('detail.cpu')}>
        {machine === null ? (
          t('detail.unmeasured')
        ) : (
          <>
            {count(machine.peak.vcpu)}
            <span className="ml-xs text-label text-text-2">
              {t('detail.of', { total: `${count(machine.allocated.vcpu)} vCPU` })}
            </span>
          </>
        )}
      </Stat>
    </>
  )
}

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB']

function bytesText(bytes: number): string {
  const power = bytes < 1 ? 0 : Math.min(Math.floor(Math.log2(bytes) / 10), UNITS.length - 1)
  return `${count(bytes / MIB ** power)} ${UNITS[power]}`
}

/** What a treatment's statements read and the time the engine took. */
function Engine({ run }: { run: DataTreatmentRun }) {
  const { t } = useTranslation('runs')
  const { measure } = run
  const zero = new Date(0).toISOString()
  return (
    <>
      <Stat label={t('detail.dataRead')}>
        {measure === null ? t('detail.unmeasured') : bytesText(measure.scannedBytes)}
      </Stat>
      <Stat label={t('detail.engineTime')}>
        {measure === null
          ? t('detail.unmeasured')
          : lengthText(zero, new Date(measure.engineMs).toISOString())}
      </Stat>
    </>
  )
}

/** Religar: a new round of the connection's copy, for who manages copies (criterion 6). */
function Reconnect({ companyId, run }: { companyId: CompanyId; run: CopyRun }) {
  const { t } = useTranslation('runs')
  const may = useMay()
  const send = useMutation(sendLakeRun)
  const listed = useQuery(connectionsQuery(companyId))
  const fell = run.run.outcome === 'ERROR' || run.run.outcome === 'INTERRUPTED'
  if (!may.manageCopies || !fell) return null
  const connection = listed.data?.connections.find((one) => one.id === run.connection.id)
  const entry = listed.data?.connectors.find((one) => one.id === connection?.connector)
  // A refused connection fails every new round: connect it again instead.
  if (connection?.state === 'NEEDS_REAUTH' && entry !== undefined) {
    return <ReconnectButton companyId={companyId} entry={entry} connection={connection} />
  }
  return (
    <>
      <Button
        variant="primary"
        disabled={send.isPending}
        onClick={() =>
          send.mutate({ params: { companyId, connectionId: run.connection.id }, body: {} })
        }
      >
        {t('detail.reconnect')}
      </Button>
      {send.isError && (
        <Alert tone="danger" className="basis-full">
          {sentenceOf(send.error)}
        </Alert>
      )}
    </>
  )
}

function OpenTreatment({ company, run }: { company: CompanyNickname; run: DataTreatmentRun }) {
  const { t } = useTranslation('runs')
  const [first] = run.models
  if (first === undefined) return null
  if (first.layer === 'gold') {
    return (
      <Link
        from="/$company"
        to="/$company/data/treatments/$name"
        params={{ company, name: first.name }}
        className={buttonVariants()}
      >
        {t('detail.openTreatment')}
      </Link>
    )
  }
  return (
    <Link
      from="/$company"
      to="/$company/data/$layer/$table"
      params={{ company, layer: first.layer, table: first.name }}
      className={buttonVariants()}
    >
      {t('detail.openTreatment')}
    </Link>
  )
}

/** Why a run fell, from what the run itself recorded, in the words of the page that owns it. */
function failuresOf(run: DataRun): readonly RunFailure[] {
  if (run.kind === 'copy') {
    if (run.run.outcome !== 'ERROR') return []
    const stopped = stoppedRunText(run.run, run.connection.name)
    const why = [stopped, lakeAnswerText(run.run)].filter((part) => part !== null).join(' ')
    const reference = run.run.system?.reference
    const text = reference ? i18n.t('runs:log.reference', { why, reference }) : why
    return [{ at: run.run.endedAt, text }]
  }
  const models = run.models.flatMap((model) =>
    model.result.status === 'FAILED' || model.result.status === 'HELD'
      ? [
          {
            at: model.result.at,
            text: `${sqlNameOf(model.layer, model.name)}: ${runText(model.result)}`,
          },
        ]
      : [],
  )
  if (run.run.state !== 'FAILED') return models
  const top = runTopText(run.run)
  return top === null ? models : [{ at: run.run.at, text: top }, ...models]
}

/** What the box at the top says: why the run fell, and who stopped a treatment's. */
function sentencesOf(run: DataRun, failures: readonly RunFailure[]): readonly string[] {
  const said = failures.map((failure) => failure.text)
  const stopped =
    run.kind === 'treatment' && run.run.state === 'STOPPED' ? runTopText(run.run) : null
  return stopped === null ? said : [stopped, ...said]
}

/** "O que escreveu": each table the treatment built, the version it built, a bar for its share and its rows. */
function Wrote({ run }: { run: DataTreatmentRun }) {
  const { t } = useTranslation(['runs', 'treatment'])
  const built = run.models.flatMap((model) =>
    model.result.status === 'BUILT' ? [{ model, rows: model.result.rows }] : [],
  )
  if (built.length === 0) return null
  const most = Math.max(1, ...built.map((one) => one.rows))
  return (
    <section className="flex flex-col gap-sm" aria-labelledby="run-wrote">
      <h3 id="run-wrote" className="text-label font-semibold">
        {t('detail.wrote')}
      </h3>
      <ul className="flex flex-col gap-sm">
        {built.map(({ model, rows }) => (
          <li key={model.name} className="flex items-center gap-md">
            <span className="min-w-0 truncate font-mono text-fact">
              {sqlNameOf(model.layer, model.name)}
            </span>
            {model.version !== null && (
              <span className="shrink-0 text-label text-text-2">
                {t('treatment:version.number', { number: model.version })}
              </span>
            )}
            <progress
              aria-hidden="true"
              max={most}
              value={rows}
              className="h-1.5 min-w-0 flex-1 appearance-none overflow-hidden rounded-pill bg-surface-3 [&::-webkit-progress-bar]:bg-surface-3 [&::-webkit-progress-value]:bg-text-2"
            />
            <span className="shrink-0 text-label">{t('detail.lines', { count: rows })}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * One run beside the list (or on its own screen on a phone): what it is, what failed, its facts
 * what it wrote and the task's own record.
 */
export function RunDetail(props: { companyId: CompanyId; company: CompanyNickname; run: DataRun }) {
  const { t } = useTranslation('runs')
  const { companyId, company, run } = props
  const pill = pillOf(run)
  const failures = failuresOf(run)
  const sentences = sentencesOf(run, failures)
  return (
    <div className="flex min-w-0 flex-col gap-md">
      <PageHeader
        level="section"
        title={<RunName companyId={companyId} run={run} />}
        description={
          <p className="text-text-2">
            {t(run.kind === 'copy' ? 'detail.copyToday' : 'detail.treatmentToday', {
              clock: clockOf(startOf(run)),
            })}
          </p>
        }
        actions={
          run.kind === 'copy' ? (
            <Reconnect companyId={companyId} run={run} />
          ) : (
            <OpenTreatment company={company} run={run} />
          )
        }
      />
      {sentences.length > 0 && (
        <AlertBox>
          <div className="flex min-w-0 flex-col gap-xs">
            {sentences.map((sentence) => (
              <Alert key={sentence} tone="danger">
                {sentence}
              </Alert>
            ))}
          </div>
        </AlertBox>
      )}
      <dl
        aria-label={t('detail.facts', { name: nameOf(run) })}
        className="grid grid-cols-2 gap-sm sm:grid-cols-3"
      >
        <Stat label={t('detail.state')}>
          <Badge tone={pill.tone}>{pill.text}</Badge>
        </Stat>
        <Stat label={t('detail.trigger')}>{triggerText(run)}</Stat>
        <Stat label={t('detail.duration')}>{durationText(run)}</Stat>
        <Stat label={t('detail.written')}>{writtenText(run)}</Stat>
        {run.kind === 'copy' ? <Machine run={run} /> : <Engine run={run} />}
      </dl>
      {run.kind === 'treatment' && <Wrote run={run} />}
      <RunLog companyId={companyId} run={run} failures={failures} />
    </div>
  )
}
