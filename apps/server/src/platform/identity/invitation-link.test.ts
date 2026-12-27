import assert from 'node:assert/strict'
import { test } from 'node:test'
import { INVITEE, id, personOn } from '../../testing/test-hub.ts'
import { acceptInvitation, codeOf, companyOn } from './test-library.ts'

async function view(
  hub: Awaited<ReturnType<typeof companyOn>>['hub'],
  invitationId: string,
  cookie?: string,
) {
  const response = await hub.app.inject({
    method: 'GET',
    url: `/api/invitations/${invitationId}`,
    headers: cookie === undefined ? {} : { cookie },
  })
  return response
}

test('o link sem sessão: NEW para o e-mail sem conta, HAS_PASSWORD para o com conta, com a empresa e o papel', async (t) => {
  const { hub, invite } = await companyOn(t)
  const invitationId = await invite()
  const first = await view(hub, invitationId)
  assert.equal(first.statusCode, 200)
  const { invitation } = Object(first.json())
  assert.deepEqual(
    [invitation.kind, invitation.email, invitation.role, invitation.company.name],
    ['NEW', INVITEE, 'admin', 'Empresa Teste'],
  )
  assert.equal(invitation.revision, undefined)
  await personOn(hub, { name: 'Davi Costa', email: INVITEE })
  assert.equal(
    Object(Object((await view(hub, invitationId)).json()).invitation).kind,
    'HAS_PASSWORD',
  )
})

test('o link com a sessão do convidado: INVITED; com a de outro e-mail: OTHER, sem dizer a empresa', async (t) => {
  const { hub, invite, ana } = await companyOn(t)
  const invitationId = await invite()
  const davi = await personOn(hub, { name: 'Davi Costa', email: INVITEE })
  const invited = Object(Object((await view(hub, invitationId, davi.cookie)).json()).invitation)
  assert.equal(invited.kind, 'INVITED')
  const other = Object(Object((await view(hub, invitationId, ana.cookie)).json()).invitation)
  assert.deepEqual(other, { kind: 'OTHER', signedInAs: 'ana@example.test' })
})

test('o link de convite cancelado, aceito, recusado ou vencido: CLOSED com o estado, sem empresa', async (t) => {
  const { hub, invite } = await companyOn(t)
  const cases: [string, string, string][] = [
    ['canceled', "now() + interval '1 day'", 'CANCELED'],
    ['accepted', "now() + interval '1 day'", 'ACCEPTED'],
    ['rejected', "now() + interval '1 day'", 'DECLINED'],
    ['pending', "now() - interval '1 second'", 'EXPIRED'],
  ]
  for (const [status, expires, state] of cases) {
    const invitationId = await invite(`${status}@example.test`)
    await hub.test.asOwner(
      `update auth.invitation set status = $1, expires_at = ${expires} where id = $2`,
      [status, invitationId],
    )
    const { invitation } = Object((await view(hub, invitationId)).json())
    assert.deepEqual(invitation, { kind: 'CLOSED', state }, status)
  }
})

test('o link de um id que não existe: 404 NOT_FOUND; a leitura não grava nada', async (t) => {
  const { hub, invite } = await companyOn(t)
  const missing = await view(hub, id())
  assert.deepEqual([missing.statusCode, codeOf(missing)], [404, 'NOT_FOUND'])
  const invitationId = await invite()
  const before = await hub.test.asOwner('select * from auth.invitation order by id')
  await view(hub, invitationId)
  assert.deepEqual(await hub.test.asOwner('select * from auth.invitation order by id'), before)
})

test('o link aceito por quem já é da empresa: JOINED', async (t) => {
  const { hub, invite } = await companyOn(t)
  const invitationId = await invite()
  const davi = await personOn(hub, { name: 'Davi Costa', email: INVITEE })
  const accepted = await acceptInvitation(hub, davi, invitationId)
  assert.equal(accepted.statusCode, 200, accepted.body)
  const { invitation } = Object((await view(hub, invitationId, davi.cookie)).json())
  assert.deepEqual([invitation.kind, invitation.company.name], ['JOINED', 'Empresa Teste'])
})
