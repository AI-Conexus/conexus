import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTestDatabase } from '../../platform/test-database.ts'

const MATRIZ = '00000000-0000-4000-8000-000000000001'
const PEDIDOS = '00000000-0000-4000-8000-000000000002'
const ELSEWHERE = '00000000-0000-4000-8000-000000000003'

type Grant = Readonly<Record<string, string>>

/** Two companies: c1 with a person, a group, a connection, a copied table and a model; c2 with a group and a connection. */
async function companies(t: Parameters<typeof createTestDatabase>[0]) {
  const { asOwner } = await createTestDatabase(t)
  await asOwner(`
    insert into auth.user (id, name, email) values ('p1', 'Ana', 'ana@example.test');
    insert into auth.company (id, name, slug, created_at, attempt_key)
      values ('c1', 'Um', 'k1', now(), 'k1'), ('c2', 'Dois', 'k2', now(), 'k2');
    insert into auth.member (id, company_id, user_id, role, created_at)
      values ('m1', 'c1', 'p1', 'member', now());
    insert into auth.team (id, company_id, name, created_at)
      values ('t1', 'c1', 'Compras', now()), ('t2', 'c2', 'Compras', now());
    insert into connectors.connection (id, company_id, connector_id, name, connector_version, state,
        sealed, key_id, linked_by, linked_at, attempt_key)
      values ('${MATRIZ}', 'c1', 'sankhya', 'Matriz', '1', 'ACTIVE', 'x', 'k', 'p1', now(), 'a1'),
             ('${ELSEWHERE}', 'c2', 'sankhya', 'Outra', '1', 'ACTIVE', 'x', 'k', 'p1', now(), 'a2');
    insert into copies.lake_copy (company_id, connector_id, connection_id, interval, created_at)
      values ('c1', 'sankhya', '${MATRIZ}', '24h', now());
    insert into copies.lake_table (id, company_id, connection_id, source_table, name, label, columns)
      values ('${PEDIDOS}', 'c1', '${MATRIZ}', 'TGFCAB', 'pedidos', 'Pedidos', '[]');
    insert into treatment.model (id, company_id, name, description, created_by, created_at)
      values ('model1', 'c1', 'margem', '', 'p1', now())`)
  let next = 0
  function give(columns: Grant, company = 'c1') {
    next += 1
    const row: Grant = {
      id: `00000000-0000-4000-9000-${String(next).padStart(12, '0')}`,
      company_id: company,
      granted_by: 'p1',
      ...columns,
    }
    const names = Object.keys(row)
    return asOwner(
      `insert into access.data_grant (${names.join(', ')}, granted_at)
       values (${names.map((_, at) => `$${at + 1}`).join(', ')}, now())`,
      Object.values(row),
    )
  }
  return { asOwner, give }
}

const EVERYONE = { to_kind: 'COMPANY' }
const TEAM = { to_kind: 'TEAM', team_id: 't1' }
const CONNECTION = { on_kind: 'CONNECTION', connection_id: MATRIZ, level: 'READ' }

test('acessos: cada forma de alvo e de objeto entra, nas três camadas', async (t) => {
  const { give } = await companies(t)
  await give({ ...EVERYONE, ...CONNECTION })
  await give({ ...TEAM, ...CONNECTION })
  await give({ to_kind: 'PERSON', person_id: 'p1', ...CONNECTION })
  await give({ ...TEAM, on_kind: 'TOOL', connection_id: MATRIZ, operation_id: 'pedidos' })
  for (const layer of ['current', 'tratado', 'negocio']) {
    await give({ ...TEAM, on_kind: 'LAYER', layer })
  }
  for (const layer of ['current', 'tratado']) {
    await give({ ...TEAM, on_kind: 'LAKE_TABLE', lake_table_id: PEDIDOS, layer })
  }
  await give({ ...TEAM, on_kind: 'TREATMENT_MODEL', treatment_model_id: 'model1' })
})

const MALFORMED: [string, Grant][] = [
  ['a empresa toda com uma pessoa', { ...EVERYONE, person_id: 'p1', ...CONNECTION }],
  ['um grupo sem o grupo', { to_kind: 'TEAM', ...CONNECTION }],
  ['uma pessoa sem a pessoa', { to_kind: 'PERSON', ...CONNECTION }],
  ['uma ligação sem nível', { ...TEAM, on_kind: 'CONNECTION', connection_id: MATRIZ }],
  ['uma ligação sem a ligação', { ...TEAM, on_kind: 'CONNECTION', level: 'READ' }],
  ['uma ferramenta sem a operação', { ...TEAM, on_kind: 'TOOL', connection_id: MATRIZ }],
  ['uma ferramenta com nível', { ...TEAM, ...CONNECTION, on_kind: 'TOOL', operation_id: 'x' }],
  ['uma camada sem a camada', { ...TEAM, on_kind: 'LAYER' }],
  ['a camada raw', { ...TEAM, on_kind: 'LAYER', layer: 'raw' }],
  ['uma tabela sem a camada', { ...TEAM, on_kind: 'LAKE_TABLE', lake_table_id: PEDIDOS }],
  [
    'uma tabela copiada na camada negocio',
    { ...TEAM, on_kind: 'LAKE_TABLE', lake_table_id: PEDIDOS, layer: 'negocio' },
  ],
  ['uma tabela sem a tabela', { ...TEAM, on_kind: 'LAKE_TABLE', layer: 'current' }],
  ['um modelo sem o modelo', { ...TEAM, on_kind: 'TREATMENT_MODEL' }],
  [
    'uma camada com uma ligação',
    { ...TEAM, on_kind: 'LAYER', layer: 'current', connection_id: MATRIZ },
  ],
  ['um alvo desconhecido', { to_kind: 'EVERYBODY', ...CONNECTION }],
]
test('acessos: o banco recusa a linha cuja forma não é a do seu tipo', async (t) => {
  const { give } = await companies(t)
  for (const [name, row] of MALFORMED) {
    await assert.rejects(give(row), { code: '23514' }, name)
  }
})

test('acessos: o mesmo acesso não entra duas vezes, com as colunas nulas contando como iguais', async (t) => {
  const { give } = await companies(t)
  await give({ ...EVERYONE, ...CONNECTION })
  await assert.rejects(give({ ...EVERYONE, ...CONNECTION, level: 'WRITE' }), { code: '23505' })
})

const FOREIGN: [string, Grant, string][] = [
  [
    'um grupo de outra empresa',
    { to_kind: 'TEAM', team_id: 't2', ...CONNECTION },
    'data_grant_team_fkey',
  ],
  [
    'uma ligação de outra empresa',
    { ...EVERYONE, ...CONNECTION, connection_id: ELSEWHERE },
    'data_grant_connection_fkey',
  ],
  [
    'quem não é membro',
    { to_kind: 'PERSON', person_id: 'nobody', ...CONNECTION },
    'data_grant_member_fkey',
  ],
]
test('acessos: o alvo e o objeto são da empresa da linha', async (t) => {
  const { give } = await companies(t)
  for (const [name, row, constraint] of FOREIGN) {
    await assert.rejects(give(row), { code: '23503', constraint }, name)
  }
  await assert.rejects(
    give({ ...EVERYONE, on_kind: 'LAKE_TABLE', lake_table_id: PEDIDOS, layer: 'current' }, 'c2'),
    { code: '23503', constraint: 'data_grant_lake_table_fkey' },
  )
  await assert.rejects(
    give({ ...EVERYONE, on_kind: 'TREATMENT_MODEL', treatment_model_id: 'model1' }, 'c2'),
    { code: '23503', constraint: 'data_grant_treatment_model_fkey' },
  )
})

const LEAVES: [string, Grant, string][] = [
  [
    'a pessoa sai',
    { to_kind: 'PERSON', person_id: 'p1', ...CONNECTION },
    "delete from auth.member where id = 'm1'",
  ],
  ['o grupo é apagado', { ...TEAM, ...CONNECTION }, "delete from auth.team where id = 't1'"],
  [
    'a tabela copiada é apagada',
    { ...EVERYONE, on_kind: 'LAKE_TABLE', lake_table_id: PEDIDOS, layer: 'tratado' },
    `delete from copies.lake_table where id = '${PEDIDOS}'`,
  ],
  [
    'o modelo é apagado',
    { ...EVERYONE, on_kind: 'TREATMENT_MODEL', treatment_model_id: 'model1' },
    "delete from treatment.model where id = 'model1'",
  ],
  // Last: the grants above are on this connection, and its copied tables leave with it.
  [
    'a ligação é apagada',
    { ...EVERYONE, ...CONNECTION },
    `delete from connectors.connection where id = '${MATRIZ}'`,
  ],
]
test('acessos: o acesso sai com o que o recebe e com o que ele abre', async (t) => {
  const { asOwner, give } = await companies(t)
  for (const [name, row, removal] of LEAVES) {
    await give(row)
    await asOwner(removal)
    assert.deepEqual(await asOwner('select id from access.data_grant'), [], name)
  }
})
