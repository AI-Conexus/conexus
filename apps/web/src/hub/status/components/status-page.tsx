import type { Start } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Fact } from '../../../components/fact.tsx'
import { PageHeader } from '../../../components/page-header.tsx'
import { failurePhrase } from '../../../platform/failure-sentence.ts'
import { HubFailure } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { statusQuery } from '../api/queries.ts'

const PHRASE = i18n.t('status:up')
const HOUR_IN_BRASILIA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function when(start: Start): string {
  if (start.state === 'NONE') return i18n.t('status:noStart')
  const part = Object.fromEntries(
    HOUR_IN_BRASILIA.formatToParts(new Date(start.startedAt)).map((p) => [p.type, p.value]),
  )
  return `${part.day}/${part.month} ${part.hour}:${part.minute}`
}

function StartRow(props: { label: string; start: Start }) {
  return (
    <Fact label={props.label}>
      <span className="font-mono tabular-nums">{when(props.start)}</span>
    </Fact>
  )
}

/** "Estado do Hub" in the Central: whether it answers, its version and its last two starts. */
export function StatusPage() {
  const { t } = useTranslation('status')
  const status = useQuery(statusQuery)
  const failure = status.error instanceof HubFailure ? status.error.code : 'INTERNAL_UNEXPECTED'
  return (
    <section className="flex flex-col gap-lg">
      <PageHeader title={t('title')} />
      {status.isError ? (
        <p role="alert" className="text-title">
          {failurePhrase(failure)}
        </p>
      ) : (
        <p className="text-title">{PHRASE}</p>
      )}
      {status.data && (
        <>
          <p className="font-mono text-fact tabular-nums text-text-2">{status.data.version}</p>
          <dl className="flex flex-col text-fact text-text-2">
            <StartRow label={t('lastStart')} start={status.data.lastStart} />
            <StartRow label={t('previousStart')} start={status.data.previousStart} />
          </dl>
        </>
      )}
    </section>
  )
}
