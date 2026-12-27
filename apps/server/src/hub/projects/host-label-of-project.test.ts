import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CompanyId, testAppOf } from '@conexus/contracts'
import { plantCompany } from '../../platform/identity/test-library.ts'
import { ANA_OWNER, hubWithMail, personOn, post } from '../../testing/test-hub.ts'
import { hostLabelOfProject } from './public.ts'

test('o endereço que nomeia o link de teste: o do Projeto vivo da empresa, e nada para o que não é', async (t) => {
  const hub = await hubWithMail(t)
  const ana = await personOn(hub, ANA_OWNER)
  const acme = CompanyId.parse(await plantCompany(hub.test, ana.id, 'Acme', 'acme'))
  const beta = CompanyId.parse(await plantCompany(hub.test, ana.id, 'Beta', 'beta'))
  async function made(companyId: string, name: string) {
    const answer = await post(hub, ana, `/api/companies/${companyId}/projects`, { name })
    return String(Object(answer.json()).project.id)
  }
  const acmeApp = await made(acme, 'Controle de Estoque Ação')
  const betaApp = await made(beta, 'Controle de Estoque Ação')
  const database = hub.test.database

  const label = await hostLabelOfProject(database, { companyId: acme, appId: acmeApp })
  assert.equal(label, 'controle-de-estoque-acao--acme')
  assert.equal(label && testAppOf(label)?.label, 'controle-de-estoque-acao--acme--teste')
  const other = await hostLabelOfProject(database, { companyId: beta, appId: betaApp })
  assert.equal(other, 'controle-de-estoque-acao--beta')

  assert.equal(await hostLabelOfProject(database, { companyId: acme, appId: betaApp }), undefined)
  assert.equal(
    await hostLabelOfProject(database, { companyId: acme, appId: 'not-a-project' }),
    undefined,
  )
  await hub.test.asOwner(`update projects.project set host_label = null`)
  assert.equal(await hostLabelOfProject(database, { companyId: acme, appId: acmeApp }), undefined)
})
