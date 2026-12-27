import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import type { ReadRequest } from '@conexus/contracts'
import { PersonId } from '@conexus/contracts'
import type { ReadDeadlines } from '../../infra/aws/aws.ts'
import { probing } from '../../infra/aws/test-aws-reads.ts'
import { awsAt } from '../../infra/aws/test-aws-wire.ts'
import { principalFor } from '../../modules/access/index.ts'
import { grantsOf, NO_LAKE } from '../../modules/access/test-grants.ts'
import { NOTAS, PARCEIROS } from '../../modules/lakehouse/ingestion/test-lake-copy.ts'
import { OF_NOTAS, treatmentOn } from '../../modules/lakehouse/transformation/test-treatment.ts'
import { groupsOf } from '../../platform/identity/test-teams.ts'
import type { Person } from '../../testing/test-hub.ts'
import { personOn } from '../../testing/test-hub.ts'

/**
 * Empresa Teste with a lake the Hub reads: two copied tables of a closed round, one more marked and
 * not copied, the `silver` notes and a `gold` table a run built, a group of Caio's, and the Athena of
 * recorded answers behind the Hub's reads.
 */
export async function lakeReadingOn(t: TestContext, readDeadlines?: ReadDeadlines) {
  const probe = probing()
  const wire = await awsAt(t, probe.reply, undefined, readDeadlines)
  const on = await treatmentOn(t, { lakeReads: wire.reads })
  await on.copyEnded([NOTAS.name, PARCEIROS.name])
  const ids = await on.rows(`select id, name from copies.lake_table`)
  function tableId(name: string): string {
    return String(ids.find((row) => row.name === name)?.id)
  }
  const venda = await on.proposed(OF_NOTAS)
  await on.approved(venda.id, venda.version)
  const run = randomUUID()
  await on.rows(
    `insert into treatment.run(id, company_id, lake_id, cause, state, "select", attempt, started_at, ended_at)
     values ($1, $2, 'k3x9a0b1c2d3', 'NOW', 'DONE', '[]', 1, now(), now())`,
    [run, on.companyId],
  )
  for (const name of ['silver__sankhya__notas', 'gold__venda'])
    await on.rows(
      `insert into treatment.model_run(run_id, company_id, name, status, rows) values ($1, $2, $3, 'BUILT', 3)`,
      [run, on.companyId, name],
    )
  const caio = await on.member('Caio', 'member')
  const compras = await groupsOf(on.hub, on.companyId).made(on.ana, 'Compras')
  assert.equal((await groupsOf(on.hub, on.companyId).add(on.ana, compras, caio.id)).statusCode, 200)
  const grants = grantsOf(on.hub, on.companyId)
  /** What the company gives the group of Caio in the lake; nothing else of the lake is Caio's. */
  async function giveCompras(lake: object) {
    const answered = await grants.lake(on.ana, { kind: 'TEAM', teamId: compras }, lake)
    assert.equal(answered.statusCode, 204, answered.body)
  }
  function principalOf(person: Person) {
    return principalFor({
      ...{ consumer: 'assistant', companyId: on.companyId, personId: PersonId.parse(person.id) },
      ...{ place: { kind: 'COMPANY' }, choice: { kind: 'ANY' } },
    })
  }
  function ask(person: Person, request: ReadRequest, signal?: AbortSignal) {
    return on.hub.data(principalOf(person), { thread: null }).read({ ...request, signal })
  }
  function stranger() {
    return personOn(on.hub, { name: 'Ze Fora', email: 'ze@example.test' })
  }
  /** The policy of each session entered into the reader, `null` for one entered with the role alone. */
  function readerPolicies() {
    return wire
      .of('AssumeRole')
      .filter(({ form }) => form.get('RoleArn')?.endsWith('-leitor'))
      .map(({ form }) => form.get('Policy'))
  }
  /** What each query the Hub started asked Athena. */
  function started() {
    return wire.of('StartQueryExecution').map(({ body }) => JSON.parse(body))
  }
  return {
    ...on,
    ...{ readerPolicies, started },
    ...{
      wire,
      probe,
      caio,
      compras,
      venda,
      giveCompras,
      ask,
      principalOf,
      stranger,
      noLake: NO_LAKE,
    },
    ...{ notas: tableId(NOTAS.name), parceiros: tableId(PARCEIROS.name) },
  }
}

export type LakeReadingOn = Awaited<ReturnType<typeof lakeReadingOn>>
