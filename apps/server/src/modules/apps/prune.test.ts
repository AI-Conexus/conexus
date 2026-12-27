import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { queued, withOwnerLock } from '../../testing/test-database.ts'
import { call, post, TEST_PRUNE_BUDGET_MS } from '../../testing/test-hub.ts'
import type { Turned } from './test-versions.ts'
import { companyForVersions, folder, send, versionNumbered } from './test-versions.ts'

function color(n: number) {
  return `#00000${n}`
}

test('poda: com a 5 no ar ficam 2 a 5; a 1 sai com Worker e arquivos; "falhou" sai no próximo envio certo', async (t) => {
  const subject = await companyForVersions(t)
  const { hub, ana } = subject
  async function idOf(turned: Promise<Turned>) {
    return (await versionNumbered(subject, (await turned).number)).id
  }
  const ids = [await idOf(send(subject, ana, folder({}, color(1))))]
  hub.cloudflare.script('upload', 'NO_ANSWER')
  assert.equal((await send(subject, ana, folder({}, color(9)))).preview?.state, 'failed')
  for (const n of [2, 3, 4]) ids.push(await idOf(send(subject, ana, folder({}, color(n)))))
  const failed = await hub.test.asOwner(
    `select number from apps.app_version where state = 'failed'`,
  )
  assert.deepEqual(failed, [], 'the failed one left with the next send that entered')
  ids.push(await idOf(send(subject, ana, folder({}, color(5)))))
  const kept = await hub.test.asOwner('select id from apps.app_version order by number')
  assert.deepEqual(
    kept.map((row) => row.id),
    ids.slice(1),
  )
  assert.deepEqual(
    hub.cloudflare.workers(),
    ids
      .slice(1)
      .map((id) => `v-${id}`)
      .sort(),
  )
  const files = await hub.test.asOwner(
    'select count(*)::int as n from apps.version_file where version_id = $1',
    [ids[0]],
  )
  assert.deepEqual(files, [{ n: 0 }])
  // Color 1's stylesheet was the first version's alone, so its bytes left with it.
  const sheets = await hub.test.asOwner(
    `select count(*)::int as n from apps.blob where convert_from(bytes, 'UTF8') like '%${color(1)}%'`,
  )
  assert.deepEqual(sheets, [{ n: 0 }])
})

test('poda: a publicada fica, mesmo mais velha que as três guardadas', async (t) => {
  const subject = await companyForVersions(t)
  const { hub, ana, versions } = subject
  const first = await versionNumbered(
    subject,
    (await send(subject, ana, folder({}, color(1)))).number,
  )
  const published = `${versions.replace(/\/versions$/, '')}/published-version`
  assert.equal((await call(hub, ana, 'PUT', published, { number: 1 })).statusCode, 200)
  for (const n of [2, 3, 4, 5, 6]) await send(subject, ana, folder({}, color(n)))
  const kept = await hub.test.asOwner('select number from apps.app_version order by number')
  assert.deepEqual(
    kept.map((row) => row.number),
    [1, 3, 4, 5, 6],
  )
  assert.ok(hub.cloudflare.workers().includes(`v-${first.id}`))
})

test('poda: o arquivo que outro Projeto nomeia no mesmo instante fica', async (t) => {
  const subject = await companyForVersions(t)
  const { hub, ana, projects } = subject
  const estoque = Object((await post(hub, ana, projects, { name: 'Estoque' })).json()).project
  for (const n of [7, 2, 3, 4]) await send(subject, ana, folder({}, color(n)))
  const sheet = createHash('sha256')
    .update(`:root{--cor:${color(7)}}`)
    .digest('hex')
  // Estoque names color 7's stylesheet in a transaction held open while Pedidos' next send prunes
  // the version that held it: the prune's delete of the blob waits, then finds it named.
  const answer = await withOwnerLock(
    hub.test,
    `with made as (
       insert into apps.app (project_id, company_id)
       select $1, company_id from apps.app limit 1 returning project_id, company_id),
     version as (
       insert into apps.app_version (id, company_id, project_id, number, state, manifest, digest,
         sent_by, attempt_key, created_at)
       select $2, company_id, project_id, 1, 'ready', '{}', repeat('0', 64), 'x', 'k', now()
         from made returning id, company_id)
     insert into apps.version_file (version_id, company_id, path, sha256, size, media_type)
     select id, company_id, 'assets/style.css', $3, 1, 'text/css' from version`,
    [estoque.id, 'e'.repeat(32), sheet],
    async (release) => {
      const sent = send(subject, ana, folder({}, color(5)))
      await queued(hub.test, 1, sent)
      await release()
      return sent
    },
  )
  assert.deepEqual(answer.preview, { state: 'ready', number: 5 })
  const versionsLeft = await hub.test.asOwner(
    `select count(*)::int as n from apps.version_file where sha256 = $1`,
    [sheet],
  )
  assert.deepEqual(versionsLeft, [{ n: 1 }])
  const bytes = await hub.test.asOwner(
    'select count(*)::int as n from apps.blob where sha256 = $1',
    [sheet],
  )
  assert.deepEqual(bytes, [{ n: 1 }])
})

test('poda: um Cloudflare lento não segura o fim do turno além do orçamento; a versão fica marcada', async (t) => {
  const subject = await companyForVersions(t)
  const { hub, ana } = subject
  const first = (await versionNumbered(subject, (await send(subject, ana)).number)).id
  for (const n of [2, 3, 4]) await send(subject, ana, folder({}, color(n)))
  const slow = hub.cloudflare.holdRemove()
  // Cloudflare answers at last, well past the budget: a turn whose send waited for it ends late.
  const late = setTimeout(slow.release, TEST_PRUNE_BUDGET_MS + 5_000)
  t.after(() => clearTimeout(late))
  const started = performance.now()
  const answer = await send(subject, ana, folder({}, color(5)))
  assert.deepEqual(answer.preview, { state: 'ready', number: 5 })
  assert.ok(performance.now() - started < TEST_PRUNE_BUDGET_MS + 2_000)
  const [marked] = await hub.test.asOwner('select state from apps.app_version where id = $1', [
    first,
  ])
  assert.deepEqual(marked, { state: 'pruning' })
  assert.ok(hub.cloudflare.workers().includes(`v-${first}`))
})
