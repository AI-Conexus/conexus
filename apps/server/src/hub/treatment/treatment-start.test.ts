import assert from 'node:assert/strict'
import { test } from 'node:test'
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
