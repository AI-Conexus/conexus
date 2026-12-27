import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeOf } from '../../platform/identity/test-library.ts'
import { demote, revokedMidway } from '../../platform/identity/test-races.ts'
import { queued } from '../../testing/test-database.ts'
import { call } from '../../testing/test-hub.ts'
import {
  counts,
  DAILY,
  EXCLUIDAS,
  finished,
  lakeCopyOn,
  NOTAS,
} from '../lakehouse/ingestion/test-lake-copy.ts'

test('remover uma ligação com o papel tirado no meio: a retirada espera o passo em curso e nada mais sai do lago; tirado antes, 404, a cópia fica e o provedor não é chamado', async (t) => {
  const on = await lakeCopyOn(t)
  const bia = await on.member('Bia', 'admin')
  function unlink(connection: string) {
    return () => call(on.hub, bia, 'DELETE', `${on.base}/${connection}`)
  }
  const first = await on.linked('Matriz')
  assert.equal((await on.put(first, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  await on.hub.lakeRuns.idle()
  // The removal holds its admission while it closes the open round; its next step is refused.
  const [unlinked, taken] = await revokedMidway(
    on.hub,
    { text: 'select 1 from copies.lake_run where connection_id = $1 for update', values: [first] },
    unlink(first),
    () => demote(on.hub, on.ana, on.companyId, bia),
  )
  assert.deepEqual([unlinked.statusCode, taken.statusCode], [404, 200], unlinked.body)
  const left = await on.rows(
    `select c.state, count(t.id)::int as tables from connectors.connection c
     join copies.lake_table t on t.connection_id = c.id where c.id = $1 group by c.state`,
    [first],
  )
  assert.deepEqual(left, [{ state: 'REMOVING', tables: 2 }], 'no table left after the role went')
  const finishing = await call(on.hub, on.ana, 'DELETE', `${on.base}/${first}`)
  assert.equal(finishing.statusCode, 200, finishing.body)

  const second = await on.linked('Filial')
  assert.equal((await on.put(second, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  await finished(on, second, ['sankhya__notas'])
  const before = await counts(on)
  const calls = on.aws.calls().length
  const served = on.fake.logins() + on.fake.logouts()
  const refused = await unlink(second)()
  assert.deepEqual([refused.statusCode, codeOf(refused)], [404, 'NOT_FOUND'])
  assert.deepEqual(await counts(on), before, 'the lake copy stays')
  assert.deepEqual(on.aws.calls().slice(calls), [], 'the lake is not touched')
  assert.equal(on.fake.logins() + on.fake.logouts(), served, 'the provider is not called')
})

test('o papel tirado durante a exclusão de uma tabela do lago: essa tabela termina de sair e a seguinte fica', async (t) => {
  const drops: string[] = []
  let takeRole: (() => ReturnType<typeof demote>) | undefined
  let taking: ReturnType<typeof demote> | undefined
  const on = await lakeCopyOn(t, {
    tables: (real) => ({
      ...real,
      drop: async (where, lake, table) => {
        if (takeRole !== undefined && taking === undefined) {
          taking = takeRole()
          // Answers at once if nothing holds the person's role over this delete.
          await queued(on.hub.test, 1, taking)
        }
        drops.push(table.name)
        return real.drop(where, lake, table)
      },
    }),
  })
  const bia = await on.member('Bia', 'admin')
  const connection = await on.linked()
  assert.equal((await on.put(connection, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  await finished(on, connection, [NOTAS.name, EXCLUIDAS.name])
  takeRole = () => demote(on.hub, on.ana, on.companyId, bia)

  const unlinked = await call(on.hub, bia, 'DELETE', `${on.base}/${connection}`)

  assert.equal((await taking)?.statusCode, 200)
  assert.deepEqual([unlinked.statusCode, codeOf(unlinked)], [404, 'NOT_FOUND'])
  assert.equal(drops.length, 3, 'the raw, bronze and silver of one table, and none after')
  const left = await on.rows(
    'select count(*)::int as n from copies.lake_table where connection_id = $1',
    [connection],
  )
  assert.deepEqual(left, [{ n: 1 }])
})
