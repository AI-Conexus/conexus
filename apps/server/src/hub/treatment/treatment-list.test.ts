import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { PAGE_SIZE } from '@conexus/hub-api'
import type { Connector } from '../connectors/public.ts'
import { CONNECTORS } from '../connectors/public.ts'
import { EARLIER_TEMPLATE } from '../copies/test-lake-copy.ts'
import type { Hub } from '../identity/test-hub.ts'
import { ANA_OWNER, call } from '../identity/test-hub.ts'
import { lakeWorld } from '../lake/test-lake.ts'
import { treatModelsOf } from './public.ts'
import type { TreatmentOn } from './test-treatment.ts'
import { OF_NOTAS, tableOf, treatmentOn } from './test-treatment.ts'

function renamedPartners(): readonly Connector[] {
  return CONNECTORS.map((connector) => {
    const { tables } = connector
    if (connector.id !== 'sankhya' || tables === undefined) return connector
    const declared = tables.declared.map((table) =>
      table.name !== 'parceiros'
        ? table
        : {
            ...table,
            treated: {
              description: {
                'pt-BR': 'Parceiros, com o nome renomeado.',
                en: 'Partners, with the name renamed.',
              },
              columns: [
                { column: 'codparc', as: 'codparc', cast: 'KEEP' as const },
                { column: 'nomeparc', as: 'nome_do_parceiro', cast: 'KEEP' as const },
              ],
            },
          },
    )
    return { ...connector, tables: { ...tables, declared } }
  })
}

async function plantHubSpot(on: TreatmentOn) {
  const connection = randomUUID()
  await on.rows(
    `insert into connectors.connection (id, company_id, connector_id, name, connector_version, state, sealed, key_id, linked_by, linked_at, attempt_key)
     values ($1, $2, 'hubspot', 'HubSpot', '1.0.0', 'ACTIVE', '\\x00', 'chave', $3, now(), $4)`,
    [connection, on.companyId, on.ana.id, randomUUID()],
  )
  await on.rows(
    `insert into copies.lake_copy (company_id, connector_id, connection_id, interval, created_at)
     values ($1, 'hubspot', $2, 'MANUAL', now())`,
    [on.companyId, connection],
  )
  await on.rows(
    `insert into copies.lake_table (id, company_id, connection_id, source_table, name, label, columns)
     values ($1, $2, $3, 'negocios', 'hubspot_negocios', 'Negócios', '[]')`,
    [randomUUID(), on.companyId, connection],
  )
}

test('os modelos da rodada: um por molde, com o SELECT do conector, e cada tratamento ligado, depois do que ele lê', async (t) => {
  const on = await treatmentOn(t)
  const venda = await on.proposed(OF_NOTAS)
  await on.proposed(OF_NOTAS, 'so_proposta')
  await on.approved(venda.id, venda.version)
  const reads = {
    source: on.hub.connectors.copies,
    treatable: on.config.aws.treatable,
  }
  const models = await on.hub.test.database.read(on.at, (tx) =>
    treatModelsOf(reads, tx, on.companyId),
  )
  assert.deepEqual(
    models.map(({ name, layer, table, after }) => [name, layer, table, after]),
    [
      ['silver__sankhya__notas', 'silver', 'sankhya__notas', []],
      ['silver__sankhya__parceiros', 'silver', 'sankhya__parceiros', []],
      ['gold__venda', 'gold', 'venda', ['silver__sankhya__notas']],
    ],
  )
  assert.match(
    models[0]?.sql ?? '',
    /CAST\("dtneg" AS DATE\) AS "dtneg"[\s\S]*FROM "bronze"\."sankhya__notas"$/,
  )
  assert.equal(models[2]?.sql, OF_NOTAS)
})

function both(portuguese: string, english = portuguese) {
  return { 'pt-BR': portuguese, en: english }
}

const TEXT = both('texto', 'text')
const NUMBER = both('número', 'number')

async function copiedColumn(on: TreatmentOn, table: string, name: string) {
  const [copied] = await on.rows(`select columns from copies.lake_table where name = $1`, [table])
  const column = Object(copied).columns.find(
    (each: { name: string }) => each.name.toLowerCase() === name,
  )
  assert.equal(typeof column?.description, 'string')
  assert.equal(typeof column?.type, 'string')
  return { type: String(column.type), description: String(column.description) }
}

async function copyIdOf(on: TreatmentOn, name: string) {
  const [copy] = await on.rows(`select id from copies.lake_table where name = $1`, [name])
  return String(copy?.id)
}

test('a tabela movida mantém o id da cópia', async (t) => {
  const on = await treatmentOn(t)
  await on.rows(
    `update copies.lake_table set silver_name = 'vendas__notas' where name = 'sankhya__notas'`,
  )
  const moved = tableOf(await on.listed(), 'silver', 'vendas__notas')
  assert.ok(moved.layer === 'silver')
  assert.equal(moved.id, await copyIdOf(on, 'sankhya__notas'))
})

test('lista: uma tabela por cópia com molde, com a descrição da coluna copiada, e quem a lê', async (t) => {
  const on = await treatmentOn(t)
  await plantHubSpot(on)
  const { type, description } = await copiedColumn(on, 'sankhya__parceiros', 'nomeparc')
  assert.equal(type, 'text')
  const view = await on.listed()
  assert.deepEqual(
    [view.lake, view.lastRun, view.tables.map((table) => `${table.layer}.${table.name}`)],
    ['CURRENT', null, ['silver.sankhya__notas', 'silver.sankhya__parceiros']],
  )
  const partners = tableOf(view, 'silver', 'sankhya__parceiros')
  assert.ok(partners.layer === 'silver')
  assert.equal(partners.id, await copyIdOf(on, 'sankhya__parceiros'))
  assert.deepEqual(
    partners.columns.find((column) => column.name === 'nomeparc'),
    { name: 'nomeparc', type: TEXT, description: both(description) },
  )
  const { id, version } = await on.proposed(OF_NOTAS)
  assert.deepEqual(tableOf(await on.listed(), 'silver', 'sankhya__notas').readBy, [])
  await on.approved(id, version)
  const read = await on.listed()
  assert.deepEqual(tableOf(read, 'silver', 'sankhya__notas').readBy, [
    { layer: 'gold', table: 'venda' },
  ])
  assert.deepEqual(tableOf(read, 'silver', 'sankhya__parceiros').readBy, [])
})

test('lista: a tabela diz o rótulo do kit, e a descrição e cada coluna o tipo nos dois idiomas: o da cópia se o molde mantém, o do cast se converte', async (t) => {
  const on = await treatmentOn(t)
  const notas = tableOf(await on.listed(), 'silver', 'sankhya__notas')
  assert.ok(notas.layer === 'silver')
  assert.deepEqual(notas.label, both('Notas e pedidos', 'Invoices and orders'))
  assert.deepEqual(
    notas.description,
    both(
      'Notas e pedidos (TGFCAB), limpos: uma linha por nota, com os tipos de negócio.',
      'Invoices and orders (TGFCAB), cleaned: one row per invoice, with the business types.',
    ),
  )
  const kept = await copiedColumn(on, 'sankhya__notas', 'nunota')
  const types = Object.fromEntries(notas.columns.map(({ name, type }) => [name, type]))
  assert.equal(kept.type, 'bigint')
  assert.deepEqual(types.nunota, NUMBER)
  assert.deepEqual(types.dtneg, both('data', 'date'))
  const parceiros = tableOf(await on.listed(), 'silver', 'sankhya__parceiros')
  assert.ok(parceiros.layer === 'silver')
  assert.deepEqual(
    parceiros.label,
    both('Parceiros (clientes e fornecedores)', 'Partners (customers and suppliers)'),
  )
})

test('lista: o molde que renomeia mostra a descrição da coluna copiada', async (t) => {
  const on = await treatmentOn(t, { catalog: renamedPartners() })
  const { type, description } = await copiedColumn(on, 'sankhya__parceiros', 'nomeparc')
  assert.equal(type, 'text')
  const key = await copiedColumn(on, 'sankhya__parceiros', 'codparc')
  const partners = tableOf(await on.listed(), 'silver', 'sankhya__parceiros')
  assert.ok(partners.layer === 'silver')
  assert.deepEqual(
    [partners.description, partners.columns],
    [
      both('Parceiros, com o nome renomeado.', 'Partners, with the name renamed.'),
      [
        { name: 'codparc', type: NUMBER, description: both(key.description) },
        { name: 'nome_do_parceiro', type: TEXT, description: both(description) },
      ],
    ],
  )
})

test('lista: a receita anterior e o lago ausente se dizem', async (t) => {
  const on = await treatmentOn(t)
  await on.rows(`update lake.company_lake set template = repeat('0', 64)`)
  assert.equal((await on.listed()).lake, 'OUTDATED')
  await on.rows('delete from lake.company_lake')
  assert.equal((await on.listed()).lake, 'NONE')
})

test('F15: o lago de uma receita anterior que ainda trata não está desatualizado, e Tratar agora abre; o de uma receita fora do conjunto está', async (t) => {
  const on = await treatmentOn(t, { treatableBefore: [EARLIER_TEMPLATE] })
  await on.rows(`update lake.company_lake set template = $1`, [EARLIER_TEMPLATE])
  assert.equal((await on.listed()).lake, 'CURRENT')
  await on.markCopiedWithoutRun('sankhya__notas')
  const now = await on.treatNow()
  assert.equal(now.statusCode, 202, now.body)
  await on.hub.treatment.idle()
  assert.equal((await on.treatRuns()).length, 1)

  await on.rows(`update lake.company_lake set template = $1`, ['b'.repeat(64)])
  assert.equal((await on.listed()).lake, 'OUTDATED')
})

async function plantRun(
  on: TreatmentOn,
  run: Readonly<{ lake: string; state: string; hours: number; rows: number | null }>,
  name: string,
) {
  const id = randomUUID()
  await on.rows(
    `insert into treatment.run (id, company_id, lake_id, cause, state, "select", attempt, started_at, ended_at, stopped_by)
     values ($1, $2, $3, 'NOW', $4, '[]', 1, now() - make_interval(hours => $5), now() - make_interval(hours => $5), $6)`,
    [id, on.companyId, run.lake, run.state, run.hours, run.state === 'STOPPED' ? on.ana.id : null],
  )
  await on.rows(
    `insert into treatment.model_run (run_id, company_id, name, status, rows) values ($1, $2, $3, $4, $5)`,
    [id, on.companyId, name, run.rows === null ? 'SKIPPED' : 'BUILT', run.rows],
  )
}

test('rodadas: a lista e o modelo mostram só as do lago de agora, a mais nova primeiro', async (t) => {
  const on = await treatmentOn(t)
  const { id } = await on.proposed(OF_NOTAS)
  const [lake] = await on.rows('select lake_id from lake.company_lake')
  const now = String(Object(lake).lake_id)
  await plantRun(on, { lake: now, state: 'DONE', hours: 3, rows: 1 }, 'gold__venda')
  await plantRun(on, { lake: now, state: 'STOPPED', hours: 2, rows: 2 }, 'gold__venda')
  await plantRun(on, { lake: 'apagado', state: 'DONE', hours: 1, rows: 9 }, 'gold__venda')
  const view = await on.listed()
  assert.deepEqual(view.lastRun?.state === 'STOPPED' ? view.lastRun.stoppedBy : view.lastRun, {
    name: ANA_OWNER.name,
  })
  const { lastRun } = tableOf(view, 'gold', 'venda')
  assert.equal(lastRun?.status === 'BUILT' ? lastRun.rows : null, 2)
  const runs = (await on.read(id)).runs
  assert.deepEqual(
    runs.map((run) => (run.status === 'BUILT' ? run.rows : null)),
    [2, 1],
  )
  assert.equal(tableOf(view, 'silver', 'sankhya__notas').lastRun, null)
})

test('lista: o modelo pulado na última rodada mostra as linhas da última boa', async (t) => {
  const on = await treatmentOn(t)
  await on.proposed(OF_NOTAS)
  const [lake] = await on.rows('select lake_id from lake.company_lake')
  const now = String(Object(lake).lake_id)
  await plantRun(on, { lake: now, state: 'DONE', hours: 3, rows: 7 }, 'gold__venda')
  await plantRun(on, { lake: now, state: 'DONE', hours: 1, rows: null }, 'gold__venda')
  const { lastRun } = tableOf(await on.listed(), 'gold', 'venda')
  assert.equal(lastRun?.status === 'BUILT' ? lastRun.rows : null, 7)
})

async function plantTreatment(hub: Hub, company: string, person: string) {
  const [model, version, run] = [randomUUID(), randomUUID(), randomUUID()]
  await hub.test.asOwner(
    `insert into treatment.model (id, company_id, name, description, created_by, created_at)
     values ($1, $2, 'venda', '', $3, now())`,
    [model, company, person],
  )
  await hub.test.asOwner(
    `insert into treatment.version (id, model_id, company_id, number, sql, inputs, hash, proposed_by, proposed_at)
     values ($1, $2, $3, 1, 'select 1', '[]', repeat('c', 64), $4, now())`,
    [version, model, company, person],
  )
  await hub.test.asOwner(
    `insert into treatment.run (id, company_id, lake_id, cause, state, "select", attempt, started_at, ended_at)
     values ($1, $2, 'lago', 'NOW', 'DONE', '[]', 1, now(), now())`,
    [run, company],
  )
  await hub.test.asOwner(
    `insert into treatment.model_run (run_id, company_id, name, version_id, status, rows)
     values ($1, $2, 'gold__venda', $3, 'BUILT', 1)`,
    [run, company, version],
  )
}

test('apagar o cliente leva os tratamentos da empresa, e só os dela', async (t) => {
  const { hub, ana, a, b } = await lakeWorld(t)
  for (const client of [a, b]) await plantTreatment(hub, client.companyId, ana.id)
  const deleted = await call(hub, ana, 'DELETE', `/api/clients/${b.companyId}`, {
    name: b.name,
    revision: 0,
  })
  assert.equal(deleted.statusCode, 204, deleted.body)
  const left = await hub.test.asOwner(
    `select 'model' as of, company_id from treatment.model
     union all select 'version', company_id from treatment.version
     union all select 'run', company_id from treatment.run
     union all select 'model_run', company_id from treatment.model_run`,
  )
  assert.deepEqual(
    left.map((row) => Object(row).company_id),
    Array(4).fill(a.companyId),
  )
})

test('rodadas: o modelo mostra uma página das rodadas do lago, a mais nova primeiro', async (t) => {
  const on = await treatmentOn(t)
  const { id } = await on.proposed(OF_NOTAS)
  const [lake] = await on.rows('select lake_id from lake.company_lake')
  const lakeId = String(Object(lake).lake_id)
  const total = PAGE_SIZE + 5
  await on.rows(
    `insert into treatment.run (id, company_id, lake_id, cause, state, "select", attempt, started_at, ended_at)
     select gen_random_uuid(), $1, $2, 'NOW', 'DONE', '[]', 1,
            now() - make_interval(mins => n), now() - make_interval(mins => n)
     from generate_series(1, $3::int) n`,
    [on.companyId, lakeId, total],
  )
  await on.rows(
    `insert into treatment.model_run (run_id, company_id, name, status, rows)
     select id, company_id, 'gold__venda', 'BUILT', 1 from treatment.run`,
  )
  const runs = (await on.read(id)).runs
  assert.equal(runs.length, PAGE_SIZE)
})

test('a lista diz silver e gold, e a camada com o nome antigo é um pedido malformado', async (t) => {
  const on = await treatmentOn(t)
  await on.proposed(OF_NOTAS)
  const layers = new Set((await on.listed()).tables.map((table) => table.layer))
  assert.deepEqual([...layers].toSorted(), ['gold', 'silver'])
  function relation(layer: string) {
    return {
      id: 'parceiro_existe',
      level: 'WARN',
      kind: 'RELATIONSHIP',
      column: 'codparc',
      to: { layer, table: 'sankhya__parceiros', column: 'codparc' },
    }
  }
  const accepted = await on.propose(OF_NOTAS, 'com_silver', on.ana, 'Vendas', [relation('silver')])
  assert.equal(accepted.statusCode, 201, accepted.body)
  const refused = await on.propose(OF_NOTAS, 'com_tratado', on.ana, 'Vendas', [relation('tratado')])
  const { code, path } = refused.json()
  assert.deepEqual(
    [refused.statusCode, code, path],
    [400, 'REQUEST_MALFORMED', '/tests/0/to/layer'],
  )
})
