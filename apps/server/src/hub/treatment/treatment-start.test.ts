import assert from 'node:assert/strict'
import { test } from 'node:test'
import { grantsOf, NO_LAKE } from '../access/test-grants.ts'
import { NOTAS } from '../copies/test-lake-copy.ts'
import { groupsOf } from '../identity/test-teams.ts'
import type { TreatmentOn } from './test-treatment.ts'
import { OF_NOTAS, treatmentOn } from './test-treatment.ts'

const BOTH = ['tratado__sankhya_notas', 'tratado__sankhya_parceiros']

test('a partida pede só os modelos que existem: o que some entre a abertura e a partida fica na seleção da rodada e fora da especificação', async (t) => {
  const on = await treatmentOn(t)
  const venda = await on.proposed(OF_NOTAS)
  await on.approved(venda.id, venda.version)
  // The model goes in the transaction that opens the run: after its selection was read, before its start.
  await on.rows(
    `create function treatment.vanish() returns trigger language plpgsql security definer as $$
     begin delete from treatment.model where name = 'venda'; return new; end $$`,
  )
  await on.rows(
    `create trigger vanish after insert on treatment.run for each row execute function treatment.vanish()`,
  )

  await on.copyEnded()

  const [run] = await on.treatRuns()
  assert.ok(run !== undefined)
  assert.deepEqual(run.select, [...BOTH, 'negocio__venda'])
  assert.equal(run.state, 'RUNNING')
  const spec = on.specIn(run.id)
  assert.deepEqual(spec.select, BOTH)
  assert.deepEqual(
    spec.models.map((model) => model.name),
    BOTH,
  )
})

test('os nomes lidos: a especificação lida do depósito traz, por modelo, onde o SQL escreve cada tabela que é modelo da rodada, e nada para current nem para a CTE', async (t) => {
  const on = await treatmentOn(t)
  const venda = await on.proposed(OF_NOTAS)
  await on.approved(venda.id, venda.version)
  const sql = `with n as (select * from "Negocio"."venda")
    select * from n join Tratado."Sankhya_Parceiros" p on p.codparc = n.codparc
    join current.sankhya_vendedores v on v.codvend = n.codvend
    union all select * from negocio.venda`
  const relatorio = await on.proposed(sql, 'relatorio')
  await on.approved(relatorio.id, relatorio.version)

  await on.copyEnded()

  const [run] = await on.treatRuns()
  assert.ok(run !== undefined)
  const { models: sent } = on.specIn(run.id)
  const models = new Map<string, (typeof sent)[number]>(sent.map((model) => [model.name, model]))
  function readOf(name: string) {
    const reads = models.get(name)?.reads ?? []
    return reads.map(({ start, end, model }) => [sql.slice(start, end), model])
  }
  assert.deepEqual(readOf('negocio__relatorio'), [
    ['"Negocio"."venda"', 'negocio__venda'],
    ['Tratado."Sankhya_Parceiros"', 'tratado__sankhya_parceiros'],
    ['negocio.venda', 'negocio__venda'],
  ])
  assert.deepEqual(models.get('negocio__relatorio')?.after, [
    'negocio__venda',
    'tratado__sankhya_parceiros',
  ])
  const ofNotas = OF_NOTAS
  assert.deepEqual(
    (models.get('negocio__venda')?.reads ?? []).map(({ start, end }) => ofNotas.slice(start, end)),
    ['tratado.sankhya_notas'],
  )
  assert.deepEqual(models.get('tratado__sankhya_notas')?.reads, [], 'a template reads only current')
})

const NOT_NULL = { id: 'sem_nulo', level: 'BLOCK', kind: 'NOT_NULL', column: 'nunota' } as const
const UNIQUE = { id: 'chave', level: 'WARN', kind: 'UNIQUE', columns: ['nunota'] } as const

/** The tests the spec the task reads gives each model, by name. */
async function testsSent(on: TreatmentOn) {
  const [run] = await on.treatRuns()
  assert.ok(run !== undefined)
  const models = on.specIn(run.id).models
  return new Map<string, (typeof models)[number]['tests']>(
    models.map((model) => [model.name, model.tests]),
  )
}

test('os testes na especificação: o molde dá os testes do molde, com a relação ao nome do lago da tabela da mesma conexão; o negócio dá os da versão ligada, e nunca os do molde nem os da proposta', async (t) => {
  const on = await treatmentOn(t)
  const venda = await on.proposed(OF_NOTAS, 'venda', [NOT_NULL])
  await on.approved(venda.id, venda.version)
  await on.changed(venda.id, OF_NOTAS, undefined, [UNIQUE])

  await on.copyEnded()

  const sent = await testsSent(on)
  assert.deepEqual(sent.get('tratado__sankhya_notas'), [
    { id: 'chave_nao_vazia_nunota', level: 'BLOCK', kind: 'NOT_NULL', column: 'nunota' },
    { id: 'chave_unica', level: 'BLOCK', kind: 'UNIQUE', columns: ['nunota'] },
    {
      id: 'parceiro_existe',
      level: 'WARN',
      kind: 'RELATIONSHIP',
      column: 'codparc',
      to: { layer: 'tratado', table: 'sankhya_parceiros', column: 'codparc' },
    },
  ])
  assert.deepEqual(
    sent.get('tratado__sankhya_parceiros')?.map(({ id }) => id),
    ['chave_nao_vazia_codparc', 'chave_unica'],
  )
  assert.deepEqual(sent.get('negocio__venda'), [NOT_NULL])
})

test('os testes na especificação: a relação do molde a uma tabela que a conexão não copia sai da especificação, e as outras ficam', async (t) => {
  const on = await treatmentOn(t)
  await on.rows(`delete from copies.lake_table where name = 'sankhya_parceiros'`)

  await on.copyEnded(['sankhya_notas'])

  const notas = (await testsSent(on)).get('tratado__sankhya_notas')
  assert.deepEqual(
    notas?.map(({ id }) => id),
    ['chave_nao_vazia_nunota', 'chave_unica'],
  )
})

const TAGS = 'context.iam.principalTags'

test('a especificação traz por modelo as marcas da tabela, a da empresa primeiro, e nunca as dos gestores nem as de uma tabela vizinha', async (t) => {
  const on = await treatmentOn(t)
  const company = `${TAGS}.hasTag("conexus-empresa") && ${TAGS}.getTag("conexus-empresa") == "${on.companyId}"`
  const team = await groupsOf(on.hub, on.companyId).made(on.ana, 'Compras')
  const carla = await on.member('Carla', 'member')
  const venda = await on.proposed(OF_NOTAS)
  await on.approved(venda.id, venda.version)
  const [notas] = await on.rows(`select id from copies.lake_table where name = $1`, [NOTAS.name])
  const tables = { tables: [String(notas?.id)] }
  const onNotas = { ...NO_LAKE, tratado: { kind: 'TABLES', ...tables } }
  const onBoth = { ...onNotas, negocio: { kind: 'MODELS', models: [venda.id] } }
  const grants = grantsOf(on.hub, on.companyId)
  const person = { kind: 'PERSON', personId: carla.id }
  // A grant of a whole area stands on the area, which the reconcile holds, not on a table.
  const onArea = { ...onNotas, current: { kind: 'LAYER' } }
  for (const [to, lake] of [
    [{ kind: 'COMPANY' }, onBoth],
    [{ kind: 'TEAM', teamId: team }, onNotas],
    [person, onArea],
  ]) {
    const answered = await grants.lake(on.ana, to ?? {}, lake ?? {})
    assert.equal(answered.statusCode, 204, answered.body)
  }
  await on.hub.lakeGrantRuns.idle()

  await on.copyEnded()

  const [run] = await on.treatRuns()
  assert.ok(run !== undefined)
  const marks = new Map<string, string[]>(
    on.specIn(run.id).models.map((model) => [model.name, model.marks]),
  )
  assert.deepEqual(marks.get('tratado__sankhya_notas'), [
    company,
    `${company} && ${TAGS}.hasTag("conexus-g-${team}")`,
    `${company} && ${TAGS}.hasTag("conexus-leitor") && ${TAGS}.getTag("conexus-leitor") == "${carla.id}"`,
  ])
  assert.deepEqual(marks.get('negocio__venda'), [company])
  assert.deepEqual(marks.get('tratado__sankhya_parceiros'), [])
  assert.ok(![...marks.values()].flat().some((mark) => mark.includes('conexus-gestor')))
})
