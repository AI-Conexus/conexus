import type { CopyRun } from '../../runs/utils/run-sentences.ts'

/**
 * One line of a source's day. Copies that brought rows one after the other are one line with the
 * hours they span; failures one after the other are one line at the hour it fell, `stillDown` while
 * no later copy brought anything. A round that is running or stopped is its own line.
 */
export type DayLine =
  | Readonly<{ kind: 'arrived'; run: CopyRun; from: string; to: string; rows: number }>
  | Readonly<{ kind: 'fell'; run: CopyRun; at: string; stillDown: boolean }>
  | Readonly<{ kind: 'other'; run: CopyRun }>

/** The day's lines, newest first, from its copies of one connection, newest first. */
export function dayLines(runs: readonly CopyRun[]): DayLine[] {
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
      if (last?.kind === 'fell') lines[lines.length - 1] = { ...last, at: startedAt }
      else lines.push({ kind: 'fell', run, at: startedAt, stillDown: !recovered })
    } else {
      lines.push({ kind: 'other', run })
    }
  }
  return lines
}
