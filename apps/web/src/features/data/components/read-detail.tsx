import type { DataReadEntry } from '@conexus/contracts'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { Fact } from '../../../components/fact.tsx'
import { CodeBlockCopyButton } from '../../../components/ui/code-block.tsx'
import { count } from '../../../platform/dates.ts'
import { QueryBlock } from '../../catalog/components/query-block.tsx'
import type { ReadNames } from '../utils/read-sentences.ts'
import { agentOf, placeOf, resultWord, whatOf, whenOf } from '../utils/read-sentences.ts'

/** The query whole, and the button that copies it. */
function Query({ sql }: { sql: string }) {
  const { t } = useTranslation('data')
  return (
    <div className="flex min-w-0 flex-col gap-sm">
      <QueryBlock query={sql} />
      <div className="flex flex-wrap items-center gap-sm">
        <CodeBlockCopyButton value={sql} size="sm" done={t('detail.queryCopied')}>
          {t('detail.copyQuery')}
        </CodeBlockCopyButton>
      </div>
    </div>
  )
}

/** The title of an open read (founder, P8). */
export function readTitle(t: TFunction<'data'>, read: DataReadEntry, now: Date): string {
  return t('detail.title', { when: whenOf(read.at, now) })
}

/**
 * One read opened (`p4-05`): who, the agent, the conversation, the tables or the operation (none for a
 * query that named no table), the query, the outcome, the rows and the time; nothing it read.
 */
export function ReadDetail(props: { read: DataReadEntry; names: ReadNames }) {
  const { t } = useTranslation('data')
  const { read, names } = props
  const live = read.verb === 'LIVE'
  return (
    <dl className="flex flex-col rounded-card bg-raised px-md py-xs shadow-1">
      <Fact label={t('detail.who')}>{read.person.name}</Fact>
      <Fact label={t('detail.agent')}>{agentOf(read)}</Fact>
      {read.threadId !== null && (
        <Fact label={t('detail.conversation')}>{placeOf(read.project)}</Fact>
      )}
      {read.threadId === null && read.project !== null && (
        <Fact label={t('detail.project')}>{placeOf(read.project)}</Fact>
      )}
      {(live || read.tables.length > 0) && (
        <Fact label={t(live ? 'detail.operation' : 'detail.tables')} stacked={!live}>
          <span className={live ? undefined : 'font-mono'}>{whatOf(read, names)}</span>
        </Fact>
      )}
      {read.query !== null && (
        <Fact label={t('detail.query')} stacked>
          <Query sql={read.query} />
        </Fact>
      )}
      <Fact label={t('detail.result')}>
        <span title={read.outcome}>{resultWord(read.outcome)}</span>
      </Fact>
      <Fact label={t('detail.rows')}>{read.rows === null ? '–' : count(read.rows)}</Fact>
      <Fact label={t('detail.time')}>{t('detail.milliseconds', { ms: count(read.ms) })}</Fact>
    </dl>
  )
}
