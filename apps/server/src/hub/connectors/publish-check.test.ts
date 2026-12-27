import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CompanyId, PersonId, ProjectId } from '@conexus/contracts'
import { grantsOf } from '../../modules/access/test-grants.ts'
import { personOf } from '../../platform/identity/index.ts'
import { memberOn } from '../../platform/identity/test-library.ts'
import { call, post } from '../../testing/test-hub.ts'
import { linkMercadoLivre, mercadoLivreOn, testOf } from './test-connections.ts'

const DECLARED = [{ connector: 'mercado-livre', operations: ['pedidos'] }]

/**
 * Two stores of the company released to one Projeto: the version that reads orders runs on both, so
 * Publicar asks of who publishes each of them. (A Projeto reads one Sankhya, founder 2026-10-29, so
 * the two connections are Mercado Livre's.)
 */
test('matriz e filial: quem publica com acesso só a uma das ligações liberadas é recusado NOT_IN_ROLE', async (t) => {
  const on = await mercadoLivreOn(t)
  const company = `/api/companies/${on.companyId}`
  const made = await post(on.hub, on.ana, `${company}/projects`, { name: 'Pedidos' })
  const projectId = ProjectId.parse(Object(made.json()).project.id)
  const stores: string[] = []
  for (const [name, account] of [
    ['Loja 1', { ref: '555000111', label: 'PRIMEIRA' }],
    ['Loja 2', { ref: '555000222', label: 'SEGUNDA' }],
  ] as const) {
    on.fake.switches.account = account
    const linked = await linkMercadoLivre(on.hub, on.ana, on.companyId, {
      connector: 'mercado-livre',
      name,
    })
    const id = String(Object(linked.json()).connection.id)
    await testOf(on.hub, on.ana, `${company}/connections`, id)
    const grant = `${company}/projects/${projectId}/connections/${id}`
    assert.equal((await call(on.hub, on.ana, 'PUT', grant)).statusCode, 200)
    stores.push(id)
  }
  const [matriz, filial] = stores
  assert.ok(matriz !== undefined && filial !== undefined)
  const dora = await memberOn(
    on.hub,
    on.companyId,
    { name: 'Dora Reis', email: 'dora@example.test' },
    'developer',
  )
  const ids = { companyId: CompanyId.parse(on.companyId), projectId }
  const scope = { kind: 'COMPANY', companyId: ids.companyId, personId: null } as const
  function lacking() {
    return on.hub.test.database.read(scope, (tx) =>
      on.hub.connectors.ungranted(
        tx,
        ids,
        DECLARED,
        personOf(PersonId.parse(dora.id), 'developer'),
      ),
    )
  }
  const grants = grantsOf(on.hub, on.companyId)
  const toDora = { kind: 'PERSON', personId: dora.id }
  await grants.set(on.ana, toDora, matriz, { kind: 'READ' })
  assert.deepEqual(
    (await lacking()).map(({ reason, operation }) => [reason, operation]),
    [['NOT_IN_ROLE', 'pedidos']],
  )
  await grants.set(on.ana, toDora, filial, { kind: 'READ' })
  assert.deepEqual(await lacking(), [])
})
