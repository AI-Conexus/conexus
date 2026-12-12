import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { NO_LAKE } from '../access/test-grants.ts'
import { DAILY, PARCEIROS } from '../copies/test-lake-copy.ts'
import type { Person } from '../identity/test-hub.ts'
import { BRUNO, call, personOn, post } from '../identity/test-hub.ts'
import { codeOf, plantCompany } from '../identity/test-library.ts'
import { refusalOf, treatmentOn } from './test-treatment.ts'

const READS_NOTAS = 'select sankhya__notas.nunota from silver.sankhya__notas'
const MOVED = 'select sankhya__notas.nunota from silver.vendas__notas AS sankhya__notas'

async function moveOn(t: TestContext, options: Parameters<typeof treatmentOn>[1] = {}) {
  const on = await treatmentOn(t, options)
  const company = `/api/companies/${on.companyId}`
  function layer(name: string) {
    return `${company}/lake-layers/${name}`
  }
  async function folder(area: string, path: string) {
    const answered = await post(on.hub, on.ana, `${layer(area)}/folders`, { path })
    assert.equal(answered.statusCode, 204, answered.body)
  }
  async function folders(area: string, who: Person = on.ana) {
    const answered = await call(on.hub, who, 'GET', `${layer(area)}/folders`)
    assert.equal(answered.statusCode, 200, answered.body)
    return answered.json()
  }
  function readers(area: string, table: string, who: Person = on.ana) {
    return call(on.hub, who, 'GET', `${layer(area)}/tables/${table}/readers`)
  }
  function move(area: string, table: string, into: string | null, who: Person = on.ana) {
    return post(on.hub, who, `${layer(area)}/tables/${table}/move`, { folder: into })
  }
  async function moved(area: string, table: string, into: string | null) {
    const answered = await move(area, table, into)
    assert.equal(answered.statusCode, 200, answered.body)
    return answered.json()
  }
  function movedTo(area: string, table: string, who: Person = on.ana) {
    return call(on.hub, who, 'GET', `${layer(area)}/tables/${table}/moved-to`)
  }
  async function mark(who: Person, lake: object) {
    const to = { kind: 'PERSON', personId: who.id }
    const body = { to, lake: { ...NO_LAKE, ...lake } }
    const answered = await call(on.hub, on.ana, 'PUT', `${company}/data-grants/lake`, body)
    assert.equal(answered.statusCode, 204, answered.body)
  }
  async function silverId() {
    const [row] = await on.rows(`select id from copies.lake_table where name = 'sankhya__notas'`)
    return String(row?.id)
  }
  /** What a move writes: each table's own `silver` name, and every version's text. */
  async function record() {
    return {
      silver: await on.rows(
        `select name, silver_name from copies.lake_table where silver_name is not null`,
      ),
      moved: await on.rows(
        `select layer, old_name from treatment.moved_table order by moved_at, old_name`,
      ),
      models: await on.rows(`select name from treatment.model order by name`),
      versions: await on.rows(`select sql from treatment.version order by model_id, number`),
    }
  }
  function renames() {
    return on.aws.calls().filter((called) => called === 'RenameTable').length
  }
  return { ...on, folder, folders, readers, move, moved, movedTo, mark, silverId, record, renames }
}

test('mover uma tabela Silver: o lago, a listagem e o SQL de quem lê passam ao nome novo, com a troca no histórico', async (t) => {
  const on = await moveOn(t)
  const venda = await on.proposed(READS_NOTAS)
  await on.approved(venda.id, venda.version)
  await on.proposed('select * from bronze.sankhya__notas', 'outra')
  await on.folder('silver', 'vendas')
  on.aws.seedTables('bronze/sankhya__notas', 'silver/sankhya__notas')

  const warned = await on.readers('silver', 'sankhya__notas')
  assert.deepEqual(warned.json(), [{ id: venda.id, name: 'venda' }])
  assert.deepEqual(await on.moved('silver', 'sankhya__notas', 'vendas'), {
    name: 'vendas__notas',
    rewritten: [{ id: venda.id, name: 'venda' }],
  })

  assert.deepEqual(on.aws.tables().sort(), ['bronze/sankhya__notas', 'silver/vendas__notas'])
  assert.deepEqual(await on.folders('silver'), [
    { path: 'sankhya', tables: ['sankhya__parceiros'] },
    { path: 'vendas', tables: ['vendas__notas'] },
  ])
  const [newest, before] = (await on.read(venda.id)).versions
  assert.deepEqual(
    [newest?.number, newest?.sql, newest?.inputs, newest?.approvedBy, newest?.renamed],
    [
      2,
      MOVED,
      [{ layer: 'silver', table: 'vendas__notas' }],
      'Ana Lima',
      {
        from: { layer: 'silver', table: 'sankhya__notas' },
        to: { layer: 'silver', table: 'vendas__notas' },
      },
    ],
  )
  assert.deepEqual([before?.number, before?.sql, before?.renamed], [1, READS_NOTAS, undefined])
})

test('a rodada depois da troca constrói a Silver pelo nome novo, ainda lendo a Bronze pelo nome da cópia', async (t) => {
  const on = await moveOn(t)
  await on.folder('silver', 'vendas')
  await on.moved('silver', 'sankhya__notas', 'vendas')
  await on.copyEnded()

  const [run] = await on.treatRuns()
  const spec = on.specIn(run?.id ?? '')
  const model = spec.models.find((each) => each.name === 'silver__vendas__notas')
  assert.equal(model?.table, 'vendas__notas')
  assert.match(model?.sql ?? '', /FROM "bronze"\."sankhya__notas"$/)
  assert.ok(!spec.models.some((each) => each.name === 'silver__sankhya__notas'))
})

test('uma proposta aberta é reescrita e continua sendo a mais nova, ainda sem aprovação', async (t) => {
  const on = await moveOn(t)
  const venda = await on.proposed(READS_NOTAS)
  await on.approved(venda.id, venda.version)
  await on.changed(venda.id, 'select n.codparc from silver.sankhya__notas n')
  await on.folder('silver', 'vendas')

  await on.moved('silver', 'sankhya__notas', 'vendas')

  const model = await on.read(venda.id)
  assert.deepEqual(
    [model.active?.number, model.active?.sql, model.proposal?.number, model.proposal?.sql],
    [3, MOVED, 4, 'select n.codparc from silver.vendas__notas n'],
  )
})

test('uma marca na tabela continua valendo depois da troca, e a Bronze fica onde está', async (t) => {
  const on = await moveOn(t)
  const caio = await on.member('Caio', 'member')
  const id = await on.silverId()
  await on.mark(caio, {
    bronze: { kind: 'TABLES', tables: [id] },
    silver: { kind: 'TABLES', tables: [id] },
  })
  await on.folder('silver', 'vendas')

  await on.moved('silver', 'sankhya__notas', 'vendas')

  assert.deepEqual(await on.folders('silver', caio), [
    { path: 'vendas', tables: ['vendas__notas'] },
  ])
  assert.deepEqual(await on.folders('bronze', caio), [
    { path: 'sankhya', tables: ['sankhya__notas'] },
  ])
})

test('voltar para a pasta do conector devolve à Silver o nome da cópia, e quem lê volta junto', async (t) => {
  const on = await moveOn(t)
  const venda = await on.proposed(READS_NOTAS)
  await on.folder('silver', 'vendas')
  await on.moved('silver', 'sankhya__notas', 'vendas')

  const back = await on.moved('silver', 'vendas__notas', 'sankhya')

  assert.equal(back.name, 'sankhya__notas')
  assert.deepEqual((await on.record()).silver, [])
  assert.equal(
    (await on.read(venda.id)).proposal?.sql,
    'select sankhya__notas.nunota from silver.sankhya__notas AS sankhya__notas',
  )
})

test('mover um modelo Gold: o nome muda, o SQL e o teste de relação de quem lê também, e a marca fica', async (t) => {
  const on = await moveOn(t)
  const venda = await on.proposed('select nunota from silver.sankhya__notas')
  await on.approved(venda.id, venda.version)
  const relation = { id: 'ligada', level: 'WARN', kind: 'RELATIONSHIP', column: 'nunota' }
  const resumo = await on.proposed('select v.nunota from gold.venda v', 'resumo', [
    { ...relation, to: { layer: 'gold', table: 'venda', column: 'nunota' } },
  ])
  const caio = await on.member('Caio', 'member')
  await on.mark(caio, { gold: { kind: 'MODELS', models: [venda.id] } })
  await on.folder('gold', 'metas')
  on.aws.seedTables('gold/venda')

  assert.deepEqual(await on.moved('gold', 'venda', 'metas'), {
    name: 'metas__venda',
    rewritten: [{ id: resumo.id, name: 'resumo' }],
  })

  assert.deepEqual(on.aws.tables(), ['gold/metas__venda'])
  assert.equal((await on.read(venda.id)).name, 'metas__venda')
  const proposal = (await on.read(resumo.id)).proposal
  assert.equal(proposal?.sql, 'select v.nunota from gold.metas__venda v')
  assert.deepEqual(proposal?.tests, [
    { ...relation, to: { layer: 'gold', table: 'metas__venda', column: 'nunota' } },
  ])
  assert.equal(proposal?.approvedAt, null)
  assert.deepEqual(await on.folders('gold', caio), [{ path: 'metas', tables: ['metas__venda'] }])
})

test('cada recusa com o seu código, sem renomear no lago nem gravar nada', async (t) => {
  const on = await moveOn(t)
  await on.proposed('select nunota from silver.sankhya__notas')
  await on.proposed('select nunota from silver.sankhya__notas', 'metas__venda')
  await on.folder('silver', 'vendas')
  await on.folder('gold', 'a'.repeat(57))
  const caio = await on.member('Caio', 'member')
  const before = await on.record()

  for (const [area, table, into, status, code] of [
    ['bronze', 'sankhya__notas', 'vendas', 422, 'LAKE_TABLE_MOVE_BRONZE'],
    ['silver', 'sankhya__vendedores', 'vendas', 404, 'NOT_FOUND'],
    ['gold', 'nada', null, 404, 'NOT_FOUND'],
    ['silver', 'sankhya__notas', 'nao_existe', 404, 'NOT_FOUND'],
    ['gold', 'venda', 'a'.repeat(57), 422, 'LAKE_TABLE_NAME_TOO_LONG'],
    ['gold', 'venda', 'metas', 409, 'LAKE_TABLE_NAME_TAKEN'],
  ] as const) {
    const refused = await on.move(area, table, into)
    assert.deepEqual([refused.statusCode, codeOf(refused)], [status, code], `${area} ${table}`)
  }
  assert.equal((await on.move('silver', 'sankhya__notas', 'vendas', caio)).statusCode, 404)
  assert.equal((await on.readers('silver', 'sankhya__notas', caio)).statusCode, 404)
  assert.deepEqual(await on.record(), before)
  assert.equal(on.renames(), 0)
})

test('um SQL que o apelido não alcança segura a troca e diz qual tratamento é', async (t) => {
  const on = await moveOn(t)
  await on.proposed('select silver.sankhya__notas.nunota from silver.sankhya__notas')
  await on.folder('silver', 'vendas')
  const before = await on.record()

  const refused = refusalOf(await on.move('silver', 'sankhya__notas', 'vendas'))

  assert.deepEqual(
    [refused.status, refused.code, refused.table],
    [409, 'LAKE_TABLE_MOVE_UNREWRITABLE', 'gold.venda'],
  )
  assert.deepEqual(await on.record(), before)
  assert.equal(on.renames(), 0)
})

test('um lago de receita antiga não recebe a troca', async (t) => {
  const on = await moveOn(t)
  await on.folder('silver', 'vendas')
  await on.rows(`update lake.company_lake set template = repeat('0', 64)`)

  const refused = await on.move('silver', 'sankhya__notas', 'vendas')

  assert.deepEqual([refused.statusCode, codeOf(refused)], [409, 'LAKE_NOT_READY'])
  assert.equal(on.renames(), 0)
})

test('com um tratamento rodando a troca espera', async (t) => {
  const on = await moveOn(t)
  await on.folder('silver', 'vendas')
  await on.markCopiedWithoutRun('sankhya__notas', 'sankhya__parceiros')
  assert.equal((await on.treatNow()).statusCode, 202)

  const refused = await on.move('silver', 'sankhya__notas', 'vendas')

  assert.deepEqual([refused.statusCode, codeOf(refused)], [409, 'LAKE_TABLE_MOVE_TREATING'])
  assert.equal(on.renames(), 0)
})

test('o lago já tem uma tabela com o nome novo: recusa, e o registro não muda', async (t) => {
  const on = await moveOn(t)
  await on.folder('silver', 'vendas')
  on.aws.seedTables('silver/sankhya__notas', 'silver/vendas__notas')

  const refused = await on.move('silver', 'sankhya__notas', 'vendas')

  assert.deepEqual([refused.statusCode, codeOf(refused)], [409, 'LAKE_TABLE_NAME_TAKEN'])
  assert.deepEqual((await on.record()).silver, [])
})

test('com a AWS fora nada muda; e a troca que parou entre o lago e o registro termina ao repetir', async (t) => {
  let down = true
  const on = await moveOn(t, {
    tables: (real) => ({
      ...real,
      rename: async (...asked) => (down ? { kind: 'NO_ANSWER' } : real.rename(...asked)),
    }),
  })
  await on.folder('silver', 'vendas')
  const refused = await on.move('silver', 'sankhya__notas', 'vendas')
  assert.deepEqual([refused.statusCode, codeOf(refused)], [503, 'COPY_AWS_UNAVAILABLE'])
  assert.deepEqual((await on.record()).silver, [])

  down = false
  on.aws.seedTables('silver/vendas__notas')
  assert.equal((await on.moved('silver', 'sankhya__notas', 'vendas')).name, 'vendas__notas')
  assert.deepEqual((await on.record()).silver, [
    { name: 'sankhya__notas', silver_name: 'vendas__notas' },
  ])
})

test('desmarcar a tabela movida apaga a Silver pelo nome dela', async (t) => {
  const on = await moveOn(t)
  await on.folder('silver', 'vendas')
  on.aws.seedTables('silver/sankhya__notas')
  await on.moved('silver', 'sankhya__notas', 'vendas')
  on.aws.seedTables('bronze/sankhya__notas')
  await on.copyEnded()

  const unmarked = await on.put(on.connection, { tables: [PARCEIROS], ...DAILY })

  assert.equal(unmarked.statusCode, 200, unmarked.body)
  assert.deepEqual(on.aws.tables(), [])
})

test('o nome que uma troca deixou leva ao nome de hoje da Silver, mesmo depois de duas trocas', async (t) => {
  const on = await moveOn(t)
  await on.folder('silver', 'vendas')
  await on.folder('silver', 'compras')

  await on.moved('silver', 'sankhya__notas', 'vendas')
  const once = await on.movedTo('silver', 'sankhya__notas')
  assert.deepEqual([once.statusCode, once.json()], [200, { name: 'vendas__notas' }])

  await on.moved('silver', 'vendas__notas', 'compras')
  for (const old of ['sankhya__notas', 'vendas__notas']) {
    const answered = await on.movedTo('silver', old)
    assert.deepEqual([answered.statusCode, answered.json()], [200, { name: 'compras__notas' }], old)
  }
  assert.equal((await on.record()).moved.length, 2)
})

test('o nome que uma troca deixou leva ao nome de hoje do modelo Gold, mesmo depois de duas trocas', async (t) => {
  const on = await moveOn(t)
  await on.proposed('select nunota from silver.sankhya__notas')
  await on.folder('gold', 'metas')
  await on.folder('gold', 'extras')

  await on.moved('gold', 'venda', 'metas')
  await on.moved('gold', 'metas__venda', 'extras')

  for (const old of ['venda', 'metas__venda']) {
    const answered = await on.movedTo('gold', old)
    assert.deepEqual([answered.statusCode, answered.json()], [200, { name: 'extras__venda' }], old)
  }
})

test('voltar ao nome antigo: o nome de hoje não leva a lugar nenhum, e o do meio leva ao de hoje', async (t) => {
  const on = await moveOn(t)
  await on.folder('silver', 'vendas')
  await on.moved('silver', 'sankhya__notas', 'vendas')
  await on.moved('silver', 'vendas__notas', 'sankhya')

  assert.equal((await on.movedTo('silver', 'sankhya__notas')).statusCode, 404)
  const middle = await on.movedTo('silver', 'vendas__notas')
  assert.deepEqual([middle.statusCode, middle.json()], [200, { name: 'sankhya__notas' }])
})

test('sem forward: nome que nunca existiu, nome de hoje, Bronze, quem não lê o tratamento e outra empresa recebem 404', async (t) => {
  const on = await moveOn(t)
  await on.folder('silver', 'vendas')
  await on.moved('silver', 'sankhya__notas', 'vendas')
  const caio = await on.member('Caio', 'member')
  const bruno = await personOn(on.hub, BRUNO)
  await plantCompany(on.hub.test, bruno.id, 'Outra Empresa')

  for (const [area, table] of [
    ['silver', 'nunca__existiu'],
    ['silver', 'vendas__notas'],
    ['gold', 'sankhya__notas'],
    ['bronze', 'sankhya__notas'],
  ] as const) {
    const refused = await on.movedTo(area, table)
    assert.deepEqual([refused.statusCode, codeOf(refused)], [404, 'NOT_FOUND'], `${area} ${table}`)
  }
  assert.equal((await on.movedTo('silver', 'sankhya__notas', caio)).statusCode, 404)
  assert.equal((await on.movedTo('silver', 'sankhya__notas', bruno)).statusCode, 404)
})

test('uma troca recusada ou que não muda o nome não deixa forward', async (t) => {
  const on = await moveOn(t)
  await on.folder('silver', 'vendas')
  on.aws.seedTables('silver/sankhya__notas', 'silver/vendas__notas')
  assert.equal((await on.move('silver', 'sankhya__notas', 'vendas')).statusCode, 409)
  assert.equal((await on.move('silver', 'sankhya__notas', 'sankhya')).statusCode, 200)
  assert.deepEqual((await on.record()).moved, [])
})

test('a tabela de um nome que deixou forward sai: o nome antigo volta a ser 404', async (t) => {
  const on = await moveOn(t)
  await on.folder('silver', 'vendas')
  await on.moved('silver', 'sankhya__notas', 'vendas')
  await on.rows(`delete from copies.lake_table where name = 'sankhya__notas'`)

  assert.equal((await on.movedTo('silver', 'sankhya__notas')).statusCode, 404)
})

test('um nome que duas tabelas já deixaram leva à que o deixou por último', async (t) => {
  const on = await moveOn(t)
  const sql = 'select nunota from silver.sankhya__notas'
  await on.proposed(sql)
  await on.proposed(sql, 'extras__venda')
  await on.folder('gold', 'metas')
  await on.folder('gold', 'compras')
  await on.moved('gold', 'venda', 'metas')
  await on.moved('gold', 'extras__venda', null)
  await on.moved('gold', 'venda', 'compras')

  const answered = await on.movedTo('gold', 'venda')

  assert.deepEqual([answered.statusCode, answered.json()], [200, { name: 'compras__venda' }])
})
