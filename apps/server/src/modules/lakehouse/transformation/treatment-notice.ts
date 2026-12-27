import type { CompanyId, PersonId, TreatmentRunId } from '@conexus/contracts'
import type { ModelName } from './treat-task.ts'

/** A model that went on hold or came back, for the people who may approve treatments to be told. */
export type TreatmentChange = Readonly<{
  companyId: CompanyId
  runId: TreatmentRunId
  name: ModelName
  kind: 'HELD' | 'BACK'
  recipients: readonly PersonId[]
  at: Date
}>

/** What the notifications give the treatment: it tells, and never throws (the close stands whatever it says). */
export type NotifyTreatment = (changes: readonly TreatmentChange[]) => Promise<void>

type Notice = Readonly<{ name: ModelName; kind: 'HELD' | 'BACK' }>

/** The last time a model built or held, as `noticesOf` reads it. */
export type BeforeStatus = 'BUILT' | 'HELD'

/**
 * The one owner of "one notice per change" (C26): before is the last BUILT or HELD status of each
 * model; SKIPPED and FAILED say nothing about the data, so they never end or start a held stretch.
 */
export function noticesOf(
  before: ReadonlyMap<ModelName, BeforeStatus>,
  after: readonly Readonly<{ name: ModelName; status: 'BUILT' | 'FAILED' | 'HELD' | 'SKIPPED' }>[],
): readonly Notice[] {
  return after.flatMap(({ name, status }): readonly Notice[] => {
    const was = before.get(name)
    switch (status) {
      case 'HELD':
        return was === 'HELD' ? [] : [{ name, kind: 'HELD' as const }]
      case 'BUILT':
        return was === 'HELD' ? [{ name, kind: 'BACK' as const }] : []
      case 'FAILED':
      case 'SKIPPED':
        return []
      default:
        return status satisfies never
    }
  })
}
