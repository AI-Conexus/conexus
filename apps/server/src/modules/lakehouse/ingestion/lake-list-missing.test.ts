import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DAILY, EXCLUIDAS, finished, lakeCopyOn, NOTAS, PARCEIROS } from './test-lake-copy.ts'
import { listed, named } from './test-lake-list.ts'

async function sankhyaHas(on: Awaited<ReturnType<typeof lakeCopyOn>>, table: string, tem: boolean) {
  const url = `http://sankhya.test/__teste/dicionario/${table}`
  const body = JSON.stringify({ tem })
  assert.equal((await on.fake.handle(new Request(url, { method: 'POST', body }))).status, 200)
}

test('a lista de Dados diz o que falta: a lista com a mãe e a leitura de domingo, a tabela comum, e nada quando volta', async (t) => {
  const on = await lakeCopyOn(t)
  await sankhyaHas(on, EXCLUIDAS.source, false)
  await sankhyaHas(on, PARCEIROS.source, false)
  const connection = await on.linked()
  assert.equal((await on.put(connection, { tables: [NOTAS, PARCEIROS], ...DAILY })).statusCode, 200)
  await finished(on, connection, [NOTAS.name])
  const tables = [NOTAS, EXCLUIDAS, PARCEIROS]
  async function missing() {
    const found = await listed(on)
    return [NOTAS, EXCLUIDAS, PARCEIROS].map((table) => named(found, table.name).missing)
  }
  const parent = { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' }
  const list = { kind: 'LIST', parent }
  assert.deepEqual(await missing(), [null, { ...list, weekly: true }, { kind: 'TABLE' }])
  assert.equal(named(await listed(on), EXCLUIDAS.name).lastRun, null)

  assert.equal((await on.put(connection, { tables, ...DAILY, fullRead: 'OFF' })).statusCode, 200)
  assert.deepEqual((await missing())[1], { ...list, weekly: false }, 'the Sunday read is off')
  const manual = { tables, interval: 'MANUAL', startDate: null, fullRead: 'WEEKLY' }
  assert.equal((await on.put(connection, manual)).statusCode, 200)
  assert.deepEqual((await missing())[1], { ...list, weekly: false }, 'MANUAL has no Sunday read')

  await sankhyaHas(on, EXCLUIDAS.source, true)
  assert.equal((await on.run(connection)).statusCode, 202)
  await on.hub.lakeRuns.idle()
  assert.deepEqual(await missing(), [null, null, { kind: 'TABLE' }], 'back, still owing its read')
})
