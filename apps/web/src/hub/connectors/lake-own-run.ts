import type { LakeCopyRun, LakeRun } from '@conexus/hub-api'

/** A table as the texts name it: its name in the lake and the label a person gave it. */
export type Named = Readonly<{ name: string; label: string }>

/** What a screen shows of a table's last round: the round as that table lived it, and the tables whose labels its sentence may name. */
export type OwnView = Readonly<{ run: LakeRun | null; tables: readonly Named[] }>

/**
 * A round that stopped on one table ends as an error for the connection, and the Hub hands every
 * table that same round. A table the round copied and applied stands up to date in it (founder,
 * #1943): its own state is in the round's list of tables. The same list gives the label of the
 * table the round stopped on, which the founder's sentence names in place of its lake name.
 */
export function ownView(
  run: LakeRun | null,
  rounds: readonly LakeCopyRun[] | undefined,
  table: Named,
): OwnView {
  const round = run === null ? undefined : rounds?.find((one) => one.run.id === run.id)
  const inRound = round?.tables ?? []
  const tables = [...inRound, table]
  if (run?.outcome !== 'ERROR') return { run, tables }
  const copied = inRound.find((one) => one.name === table.name)?.state === 'COPIED'
  if (!copied) return { run, tables }
  const { id, startedAt, whole, attempt, endedAt, read, written, machine } = run
  return {
    run: { id, startedAt, whole, attempt, endedAt, read, written, machine, outcome: 'COMPLETE' },
    tables,
  }
}
