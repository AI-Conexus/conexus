import assert from 'node:assert/strict'
import { test } from 'node:test'
import { serveEnvironment } from '../../platform/test-database.ts'
import { startHub } from '../../platform/test-hub-process.ts'
import { hubPorts } from '../../platform/test-port.ts'
import { until } from '../../platform/test-until.ts'
import { lakeRunOn } from './test-lake-run.ts'

/** The clock's first write of a Hub's start fails, as with a database lost at that moment. */
const REFUSED_UPDATE = `
  create function copies.refuse_copy_update() returns trigger language plpgsql as
    'begin raise exception ''refused by the test''; end';
  create trigger refuse_copy_update before update on copies.lake_copy
    for each row execute function copies.refuse_copy_update()`

test('a partida do relógio falha com uma rodada aberta: o Hub sai com 1, para o Docker o subir de novo', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([{ source: 'TGFCAB', name: 'sankhya_notas' }])
  await on.rows(
    `insert into copies.lake_run (id, company_id, connection_id, started_at, whole, attempt)
     values (gen_random_uuid(), $1, $2, now(), false, 1)`,
    [on.companyId, connection],
  )
  await on.rows(REFUSED_UPDATE)

  const hub = startHub(t, serveEnvironment(t, on.hub.test.runtimeUrl, await hubPorts()))
  let code: number | null | undefined
  void hub.exited.then((exited) => {
    code = exited
  })
  await until(() => code !== undefined, 'the Hub whose start failed ends', 30_000)

  assert.equal(code, 1)
})
