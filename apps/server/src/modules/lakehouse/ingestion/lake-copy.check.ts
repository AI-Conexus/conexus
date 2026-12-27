import type { ConnectionId } from '@conexus/contracts'
import { setLakeCopy } from '@conexus/contracts'
import type { FastifyInstance } from 'fastify'
import type { CommandTx } from '../../../infra/database/database.ts'
import { answer, serve } from '../../../infra/http/http.ts'
import { addRows } from './lake-copy-rows.ts'
import { dropCopy, writePlan } from './lake-copy-write.ts'

// Never called: `npm run typecheck` fails if a route can write the copy around the common piece of an
// edit (card #2350, criterion 3).
export function writtenAroundThePiece(
  app: FastifyInstance,
  tx: CommandTx,
  connection: ConnectionId,
  written: Parameters<typeof writePlan>[1],
): void {
  // @ts-expect-error: an edit's handler answers only what the piece compared.
  serve(app, setLakeCopy, async () => answer(null))
  // @ts-expect-error: the copy is written only in the transaction the piece hands out.
  void writePlan(tx, written)
  // @ts-expect-error: and taken only there.
  void dropCopy(tx, connection, written)
  // @ts-expect-error: a person's rows are marked only there.
  void addRows(tx, written.at, written.plan.add, written.created)
}
