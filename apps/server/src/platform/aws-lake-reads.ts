import type { LakeQueryAnswer } from './aws-athena.ts'
import { queryLake } from './aws-athena.ts'
import type { ReaderTags } from './aws-reader.ts'
import type { Attempt, LakeWhere, ReadVerb } from './aws-session.ts'
import type { FailureLog } from './failure.ts'

/** One read of the lake: the verb whose deadline it has, where an unqualified name reads, and the SQL. */
type LakeRead = Readonly<{
  verb: ReadVerb
  database: string
  sql: string
  signal?: AbortSignal
}>

/** A read's answer, or `NOT_GRANTED` for an asker in more teams than a session carries. */
type LakeReadAnswer = LakeQueryAnswer | Readonly<{ kind: 'NOT_GRANTED' }>

/** The lake's reads (card #1647): each as the asker, through the reader role entered with the asker's tags. */
export type LakeReads = Readonly<{
  read(at: LakeWhere, tags: ReaderTags, read: LakeRead): Promise<LakeReadAnswer>
}>

/** The adapter of the lake's reads, over the one door of every AWS call (C56). */
export function lakeReadsOf(attempt: Attempt, log: FailureLog): LakeReads {
  return {
    async read(at, tags, read) {
      const answer = await attempt.reads(
        at,
        tags,
        read.verb,
        ({ athena, abortSignal }) =>
          queryLake(athena, { ...read, lake: at.lake, signal: abortSignal, log }),
        read.signal,
      )
      switch (answer.kind) {
        case 'DONE':
          return answer.value
        case 'TOO_MANY_GROUPS':
          return { kind: 'NOT_GRANTED' }
        case 'UNREACHABLE':
          return answer
        default:
          return answer satisfies never
      }
    },
  }
}
