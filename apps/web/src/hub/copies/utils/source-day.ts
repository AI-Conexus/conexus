import type { CopyRun } from '../../runs/utils/run-sentences.ts'

/**
 * One line of a source's day. Copies that brought rows one after the other are one line with the
 * hours they span; failures one after the other are one line at the hour it fell, `stillDown` while
 * no later copy brought anything or a table still ends on one of them. A round that is running or
 * stopped is its own line.
 */
export type DayLine =
  | Readonly<{ kind: 'arrived'; run: CopyRun; from: string; to: string; rows: number }>
  | Readonly<{ kind: 'fell'; run: CopyRun; at: string; stillDown: boolean }>
  | Readonly<{ kind: 'other'; run: CopyRun }>

/**
 * The day's lines, newest first, from its copies of one connection, newest first. `standing` are the
 * rounds some table still ends on fallen: a later round of other tables did not repair them.
 */
export function dayLines(runs: readonly CopyRun[], standing: ReadonlySet<string>): DayLine[] {
  const lines: DayLine[] = []
  let recovered = false
  for (const run of runs) {
    const last = lines.at(-1)
    const { startedAt } = run.run
    if (run.run.outcome === 'COMPLETE') {
      recovered = true
      if (last?.kind === 'arrived') {
        const rows = last.rows + run.run.written
        lines[lines.length - 1] = { ...last, from: startedAt, rows }
      } else {
        const span = { from: startedAt, to: startedAt, rows: run.run.written }
        lines.push({ kind: 'arrived', run, ...span })
      }
    } else if (run.run.outcome === 'ERROR') {
      const stillDown = !recovered || standing.has(run.run.id)
      if (last?.kind === 'fell') {
        lines[lines.length - 1] = { ...last, at: startedAt, stillDown: last.stillDown || stillDown }
      } else lines.push({ kind: 'fell', run, at: startedAt, stillDown })
    } else {
      lines.push({ kind: 'other', run })
    }
  }
  return lines
}
