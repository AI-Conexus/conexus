import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { listTreatedTableRuns, ProposedTreatment } from '@conexus/contracts'
import type { Connector } from '../../modules/connectors/index.ts'
import { CONNECTORS } from '../../modules/connectors/index.ts'
import { codeOf, plantCompany, removeMemberOf } from '../../platform/identity/test-library.ts'
import { ANA_OWNER, BRUNO, call, personOn } from '../../testing/test-hub.ts'
import { EARLIER_TEMPLATE } from '../copies/test-lake-copy.ts'
import { treatModelsOf } from './public.ts'
import { moveOn } from './test-table-move.ts'
import type { TreatmentOn } from './test-treatment.ts'
import { OF_NOTAS, plantRun, tableOf, tableRuns, treatmentOn } from './test-treatment.ts'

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

test('proposer left: the list says the name', async (t) => {
  const on = await treatmentOn(t)
  const caio = await on.member('Caio', 'admin')
  const response = await on.propose(OF_NOTAS, 'venda', caio)
  assert.equal(response.statusCode, 201, response.body)
  const { id, version } = ProposedTreatment.parse(response.json())
  await on.approved(id, version, caio)
  const changed = await on.change(id, OF_NOTAS, caio, 'New description')
  assert.equal(changed.statusCode, 201, changed.body)
  const removed = await removeMemberOf(on.hub, on.ana, on.companyId, caio.id)
  assert.equal(removed.statusCode, 200, removed.body)

  const table = tableOf(await on.listed(), 'gold', 'venda')
  assert.equal(table.layer, 'gold')
  assert.equal(table.active?.proposedBy, 'Caio')
  assert.equal(table.active?.approvedBy, 'Caio')
  assert.equal(table.proposal?.proposedBy, 'Caio')
  assert.equal(table.proposal?.approvedBy, null)
  assert.equal(table.proposal?.approvedAt, null)

  const outsider = await personOn(on.hub, BRUNO)
  await plantCompany(on.hub.test, outsider.id, 'Outra')
  const nonReader = await on.member('Davi', 'developer')
  for (const who of [caio, outsider, nonReader]) {
    const denied = await call(on.hub, who, 'GET', on.base)
    assert.deepEqual([denied.statusCode, codeOf(denied)], [404, 'NOT_FOUND'])
    assert.doesNotMatch(denied.body, /Caio/)
  }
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
  assert.deepEqual(
    partners.columns.find((column) => column.name === 'nomeparc'),
    { name: 'nomeparc', type: TEXT, description: both(description) },
  )
  const { id, version } = await on.proposed(OF_NOTAS)
  const venda = [{ layer: 'gold', table: 'venda' }]
  assert.deepEqual(tableOf(await on.listed(), 'silver', 'sankhya__notas').readBy, venda)
  await on.approved(id, version)
  const read = await on.listed()
  assert.deepEqual(tableOf(read, 'silver', 'sankhya__notas').readBy, venda)
  assert.deepEqual(tableOf(read, 'silver', 'sankhya__parceiros').readBy, [])
})

test('lista: quem só testa a relação com a tabela também a lê, com a versão em uso ou à espera', async (t) => {
  const on = await moveOn(t)
  const relation = { id: 'ligada', level: 'WARN', kind: 'RELATIONSHIP', column: 'codparc' }
  const venda = await on.proposed('select codparc from silver.sankhya__parceiros', 'venda', [
    { ...relation, to: { layer: 'silver', table: 'sankhya__notas', column: 'codparc' } },
  ])
  async function readers() {
    return tableOf(await on.listed(), 'silver', 'sankhya__notas').readBy
  }
  const expected = [{ layer: 'gold', table: 'venda' }]
  assert.deepEqual(await readers(), expected)
  await on.approved(venda.id, venda.version)
  assert.deepEqual(await readers(), expected)
  const mover = await on.readers('silver', 'sankhya__notas')
  assert.deepEqual([mover.statusCode, mover.json()], [200, [{ id: venda.id, name: 'venda' }]])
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

test('rodadas de uma tabela: o histórico e a última rodada vêm só do lago atual', async (t) => {
  const on = await treatmentOn(t)
  await on.proposed(OF_NOTAS)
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
  assert.equal(tableOf(view, 'silver', 'sankhya__notas').lastRun, null)
  const history = await tableRuns(on, 'gold', 'venda')
  assert.equal(history.statusCode, 200, history.body)
  const runs = listTreatedTableRuns.success.body.parse(history.json())
  assert.deepEqual(
    runs.map(({ result }) => (result.status === 'BUILT' ? result.rows : null)),
    [2, 1],
  )
})

test('linhas da última que construiu, mesmo depois de uma rodada pulada, retida ou caída', async (t) => {
  const on = await treatmentOn(t)
  await on.proposed(OF_NOTAS)
  const [current] = await on.rows('select lake_id from lake.company_lake')
  const lake = String(current?.lake_id)
  const name = 'gold__venda'
  await plantRun(on, { lake, state: 'DONE', hours: 5, rows: 50 }, name)
  await plantRun(on, { lake, state: 'DONE', hours: 4, rows: 120 }, name)
  await plantRun(on, { lake: 'apagado', state: 'DONE', hours: 1, rows: 999 }, name)
  await plantRun(on, { lake, state: 'DONE', hours: 3, rows: null }, name)
  const { lastRun } = tableOf(await on.listed(), 'gold', 'venda')
  assert.equal(lastRun?.status === 'BUILT' ? lastRun.rows : null, 120)

  for (const [status, hours] of [
    ['HELD', 2],
    ['FAILED', 1],
  ] as const) {
    await plantRun(on, { lake, state: 'DONE', hours, rows: null, status }, name)
    const view = await on.listed()
    const venda = tableOf(view, 'gold', 'venda')
    assert.deepEqual([venda.lastRun?.status, venda.rows], [status, 120])
    assert.equal(tableOf(view, 'silver', 'sankhya__notas').rows, null)
  }
})
