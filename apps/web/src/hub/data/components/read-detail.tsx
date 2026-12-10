import type { DataReadEntry } from '@conexus/hub-api'
import { Fact } from '../../../components/fact.tsx'
import { CodeBlockCopyButton } from '../../../components/ui/code-block.tsx'
import { count } from '../../../platform/dates.ts'
import { QueryBlock } from '../../copies/components/query-block.tsx'
import type { ReadNames } from '../text.ts'
import { agentOf, placeOf, resultWord, whatOf, whenOf } from '../text.ts'

/** The query whole, and the button that copies it. */
function Query({ sql }: { sql: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-sm">
      <QueryBlock query={sql} />
      <div className="flex flex-wrap items-center gap-sm">
        <CodeBlockCopyButton value={sql} size="sm" done="Consulta copiada">
          Copiar a consulta
        </CodeBlockCopyButton>
      </div>
    </div>
  )
}

/** The title of an open read (founder, P8). */
export function readTitle(read: DataReadEntry, now: Date): string {
  return `Leitura de ${whenOf(read.at, now)}`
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
      <Fact label="Quem">{read.person.name}</Fact>
      <Fact label="Agente">{agentOf(read)}</Fact>
      {read.threadId !== null && <Fact label="Conversa">{placeOf(read.project)}</Fact>}
      {read.threadId === null && read.project !== null && (
        <Fact label="Projeto">{placeOf(read.project)}</Fact>
      )}
      {(live || read.tables.length > 0) && (
        <Fact label={live ? 'Operação' : 'Tabelas'} stacked={!live}>
          <span className={live ? undefined : 'font-mono'}>{whatOf(read, names)}</span>
        </Fact>
      )}
      {read.query !== null && (
        <Fact label="Consulta" stacked>
          <Query sql={read.query} />
        </Fact>
      )}
      <Fact label="Resultado">
        <span title={read.outcome}>{resultWord(read.outcome)}</span>
      </Fact>
      <Fact label="Linhas">{read.rows === null ? '–' : count(read.rows)}</Fact>
      <Fact label="Tempo">{`${count(read.ms)} ms`}</Fact>
    </dl>
  )
}
