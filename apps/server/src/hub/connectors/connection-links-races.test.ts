import assert from 'node:assert/strict'
import { test } from 'node:test'
import { counts, DAILY, finished, lakeCopyOn, NOTAS } from '../copies/test-lake-copy.ts'
import { call } from '../identity/test-hub.ts'
import { codeOf } from '../identity/test-library.ts'
import { demote, revokedMidway } from '../identity/test-races.ts'

test('remover uma ligação com o papel tirado ao mesmo tempo: a retirada espera a remoção; tirado antes, 404, a cópia do lago fica e o provedor não é chamado', async (t) => {
  const on = await lakeCopyOn(t)
  const bia = await on.member('Bia', 'admin')
  function unlink(connection: string) {
    return () => call(on.hub, bia, 'DELETE', `${on.base}/${connection}`)
  }
  const first = await on.linked('Matriz')
  assert.equal((await on.put(first, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  await on.hub.lakeRuns.idle()
  // The removal closes the open round between its admission and the row's delete.
  const [unlinked, taken] = await revokedMidway(
    on.hub,
    { text: 'select 1 from copies.lake_run where connection_id = $1 for update', values: [first] },
    unlink(first),
    () => demote(on.hub, on.ana, on.companyId, bia),
  )
  assert.deepEqual([unlinked.statusCode, taken.statusCode], [200, 200], unlinked.body)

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
