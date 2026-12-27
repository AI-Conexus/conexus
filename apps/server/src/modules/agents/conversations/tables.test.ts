import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTestDatabase } from '../../../testing/test-database.ts'

const TS = 'timestamp with time zone'

test('catálogo: as colunas, as chaves, os três check, o único e o índice da conversa', async (t) => {
  const { asOwner } = await createTestDatabase(t)
  const columns = await asOwner(
    `select column_name || ' ' || data_type || ' ' || is_nullable || ' ' || coalesce(column_default, '') as "column"
       from information_schema.columns
      where table_schema = 'projects' and table_name = 'conversation' order by ordinal_position`,
  )
  assert.deepEqual(
    columns.map((row) => row.column),
    [
      'id uuid NO ',
      'company_id text NO ',
      'project_id text YES ',
      'person_id text NO ',
      'agent text NO ',
      "visibility text NO 'private'::text",
      'attempt_key text NO ',
      `created_at ${TS} NO `,
    ],
  )
  const constraints = await asOwner(
    `select conname as name, contype as type, confdeltype as "onDelete" from pg_constraint
      where conrelid = 'projects.conversation'::regclass and contype <> 'n' order by conname`,
  )
  assert.deepEqual(constraints, [
    { name: 'conversation_agent', type: 'c', onDelete: ' ' },
    { name: 'conversation_attempt_key', type: 'u', onDelete: ' ' },
    { name: 'conversation_builder_in_project', type: 'c', onDelete: ' ' },
    { name: 'conversation_company_id_fkey', type: 'f', onDelete: 'c' },
    { name: 'conversation_member_fkey', type: 'f', onDelete: 'c' },
    { name: 'conversation_pkey', type: 'p', onDelete: ' ' },
    { name: 'conversation_project_fkey', type: 'f', onDelete: 'c' },
    { name: 'conversation_visibility', type: 'c', onDelete: ' ' },
  ])
  const index = await asOwner(
    `select indexdef from pg_indexes where indexname = 'conversation_owner_idx'`,
  )
  assert.deepEqual(index, [
    {
      indexdef:
        'CREATE INDEX conversation_owner_idx ON projects.conversation USING btree (company_id, person_id, project_id, created_at)',
    },
  ])
})

test('catálogo: a política é só da empresa e a linha só aceita o que a v1 conhece', async (t) => {
  const { asOwner } = await createTestDatabase(t)
  const policies = await asOwner(
    `select policyname || ' ' || roles::text || ' ' || cmd as policy
       from pg_policies where schemaname = 'projects' and tablename = 'conversation'`,
  )
  assert.deepEqual(
    policies.map((row) => row.policy),
    ['company_all {hub_company} ALL'],
  )
  const secured = await asOwner(
    `select relrowsecurity as secured from pg_class where oid = 'projects.conversation'::regclass`,
  )
  assert.deepEqual(secured, [{ secured: true }])
  const grants = await asOwner(
    `select grantee, privilege_type from information_schema.role_table_grants
      where table_schema = 'projects' and table_name = 'conversation' and grantee like 'hub_%'
      order by grantee, privilege_type`,
  )
  assert.deepEqual(grants, [
    { grantee: 'hub_company', privilege_type: 'DELETE' },
    { grantee: 'hub_company', privilege_type: 'INSERT' },
    { grantee: 'hub_company', privilege_type: 'SELECT' },
  ])
})
