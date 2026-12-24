// Defect: an edit ships that nobody proved refuses a write over another person's change.
import { test } from 'node:test'
import type { EditNotOnThePiece } from '@conexus/hub-api'
import type * as api from '@conexus/hub-api'
import type { EditCase } from '../../platform/test-edit.ts'
import { editRaces } from '../../platform/test-edit.ts'
import { counts, EXCLUIDAS, finished, lakeCopyOn, NOTAS } from '../copies/test-lake-copy.ts'

type Api = typeof api
/** Every edit the contract declares: one without a case here does not compile. */
type EditId = Exclude<
  {
    [Name in keyof Api]: Api[Name] extends { id: infer Id; write: { kind: 'edit' } } ? Id : never
  }[keyof Api],
  EditNotOnThePiece
>

const setLakeCopy: EditCase = async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  const first = await on.put(connection, { tables: [NOTAS], interval: '24h', startDate: null })
  on.viewOf(first)
  // Closed, so the answer's view reads no open round's progress from AWS.
  await finished(on, connection, [NOTAS.name, EXCLUIDAS.name])
  return {
    test: on.hub.test,
    hold: 'lock table copies.lake_copy in access exclusive mode',
    read: async () => on.viewOf(await on.get(connection)).saved,
    save: (body) => on.send(connection, body),
    changes: [{ interval: '1h' }, { interval: '6h' }],
    count: async () => ({ ...(await counts(on)), aws: on.aws.calls().length }),
  }
}

const CASES = { setLakeCopy } satisfies Record<EditId, EditCase>
// @ts-expect-error: an edit left without its case.
export const WITHOUT_A_CASE = {} satisfies Record<EditId, EditCase>

for (const [id, editCase] of Object.entries(CASES)) {
  test(`${id}: de duas gravações da mesma leitura soltas juntas, uma vale e a outra é recusada`, (t) =>
    editRaces(t, editCase))
}
