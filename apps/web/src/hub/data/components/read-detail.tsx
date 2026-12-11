import type { DataReadEntry } from '@conexus/hub-api'
import { Fact } from '../../../components/fact.tsx'
import { CodeBlockCopyButton } from '../../../components/ui/code-block.tsx'
import { count } from '../../../platform/dates.ts'
import { i18n } from '../../../platform/i18n.ts'
import { QueryBlock } from '../../copies/components/query-block.tsx'
import type { ReadNames } from '../utils/read-sentences.ts'
import { agentOf, placeOf, resultWord, whatOf, whenOf } from '../utils/read-sentences.ts'

/** The query whole, and the button that copies it. */
function Query({ sql }: { sql: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-sm">
      <QueryBlock query={sql} />
      <div className="flex flex-wrap items-center gap-sm">
        <CodeBlockCopyButton value={sql} size="sm" done={i18n.t('data:detail.queryCopied')}>
          {i18n.t('data:detail.copyQuery')}
        </CodeBlockCopyButton>
      </div>
    </div>
  )
}

/** The title of an open read (founder, P8). */
export function readTitle(read: DataReadEntry, now: Date): string {
  return i18n.t('data:detail.title', { when: whenOf(read.at, now) })
}

/**
 * One read opened (`p4-05`): who, the agent, the conversation, the tables or the operation (none for a
 * query that named no table), the query, the outcome, the rows and the time; nothing it read.
 */
export function ReadDetail(props: { read: DataReadEntry; names: ReadNames }) {
  const { read, names } = props
  const live = read.verb === 'LIVE'
  return (
    <dl className="flex flex-col">
      <Fact label={i18n.t('data:detail.who')}>{read.person.name}</Fact>
      <Fact label={i18n.t('data:detail.agent')}>{agentOf(read)}</Fact>
      {read.threadId !== null && (
        <Fact label={i18n.t('data:detail.conversation')}>{placeOf(read.project)}</Fact>
      )}
      {read.threadId === null && read.project !== null && (
        <Fact label={i18n.t('data:detail.project')}>{placeOf(read.project)}</Fact>
      )}
      {(live || read.tables.length > 0) && (
        <Fact label={i18n.t(live ? 'data:detail.operation' : 'data:detail.tables')} stacked={!live}>
          <span className={live ? undefined : 'font-mono'}>{whatOf(read, names)}</span>
        </Fact>
      )}
      {read.query !== null && (
        <Fact label={i18n.t('data:detail.query')} stacked>
          <Query sql={read.query} />
        </Fact>
      )}
      <Fact label={i18n.t('data:detail.result')}>
        <span title={read.outcome}>{resultWord(read.outcome)}</span>
      </Fact>
      <Fact label={i18n.t('data:detail.rows')}>{read.rows === null ? '–' : count(read.rows)}</Fact>
      <Fact label={i18n.t('data:detail.time')}>
        {i18n.t('data:detail.milliseconds', { ms: count(read.ms) })}
      </Fact>
    </dl>
  )
}
