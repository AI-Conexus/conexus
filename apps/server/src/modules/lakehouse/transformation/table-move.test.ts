import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeOf } from '../../../platform/identity/test-library.ts'
import { DAILY, PARCEIROS } from '../ingestion/test-lake-copy.ts'
import { moveOn } from './test-table-move.ts'
import { refusalOf } from './test-treatment.ts'

const READS_NOTAS = 'select sankhya__notas.nunota from silver.sankhya__notas'
const MOVED = 'select sankhya__notas.nunota from silver.vendas__notas AS sankhya__notas'

test('mover uma tabela Silver: o lago, a listagem e o SQL de quem lê passam ao nome novo, com a troca no histórico', async (t) => {
  const on = await moveOn(t)
  const venda = await on.proposed(READS_NOTAS)
  await on.approved(venda.id, venda.version)
  await on.proposed('select * from bronze.sankhya__notas', 'outra')
  await on.folder('silver', 'vendas')
  on.aws.seedTables('bronze/sankhya__notas', 'silver/sankhya__notas')

  const warned = await on.readers('silver', 'sankhya__notas')
  assert.deepEqual(warned.json(), [{ id: venda.id, name: 'venda' }])
  const notas = await on.idOf('silver', 'sankhya__notas')
  assert.deepEqual(await on.moved('silver', 'sankhya__notas', 'vendas'), {
    name: 'vendas__notas',
    rewritten: [{ id: venda.id, name: 'venda' }],
  })

  const record = await on.record()
  const renames = on.renames()
  const again = await on.move('silver', 'sankhya__notas', 'vendas', on.ana, notas)
  assert.equal(again.statusCode, 200, again.body)
  assert.equal(Object(again.json()).name, 'vendas__notas')
  assert.deepEqual([await on.record(), on.renames()], [record, renames], 'a repeat moves nothing')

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

test('antes de mover, o Hub diz por nome quem deixa de ler e quem passa a ler', async (t) => {
  const on = await moveOn(t)
  const [bruna, caio, dora] = [
    await on.member('Bruna', 'member'),
    await on.member('Caio', 'member'),
    await on.member('Dora', 'developer'),
  ]
  await on.folder('silver', 'estoque')
  const sales = await on.group('Vendas', caio, dora)
  const stock = await on.group('Estoque')
  function folder(path: string, tables: readonly string[] = []) {
    return { silver: { kind: 'FOLDERS', folders: [path], tables } }
  }
  await on.grant({ kind: 'TEAM', teamId: sales }, folder('sankhya'))
  await on.grant({ kind: 'TEAM', teamId: stock }, folder('estoque'))
  await on.mark(bruna, folder('estoque'))
  // A mark on the table itself goes with it, under a folder mark too.
  await on.mark(dora, folder('sankhya', [await on.silverId()]))

  const left = [
    { kind: 'TEAM', teamId: sales, name: 'Vendas' },
    { kind: 'PERSON', personId: caio.id, name: 'Caio' },
  ]
  for (const [into, gains] of [
    [
      'estoque',
      [
        { kind: 'TEAM', teamId: stock, name: 'Estoque' },
        { kind: 'PERSON', personId: bruna.id, name: 'Bruna' },
      ],
    ],
    [null, []],
  ] as const) {
    const answered = await on.reach('silver', 'sankhya__notas', into)
    assert.deepEqual([answered.statusCode, answered.json()], [200, { loses: left, gains }])
  }

  // Who already reads by the old folder and will by the company's new one neither gains nor loses.
  await on.grant({ kind: 'COMPANY' }, folder('estoque'))
  const all = (await on.reach('silver', 'sankhya__notas', 'estoque')).json()
  assert.deepEqual(all, {
    loses: [],
    gains: [
      { kind: 'COMPANY' },
      { kind: 'TEAM', teamId: stock, name: 'Estoque' },
      { kind: 'PERSON', personId: bruna.id, name: 'Bruna' },
    ],
  })

  // What the whole company loses is said once: not again for a member with no mark of their own.
  await on.grant({ kind: 'COMPANY' }, folder('sankhya'))
  assert.deepEqual((await on.reach('silver', 'sankhya__notas', null)).json(), {
    loses: [{ kind: 'COMPANY' }, ...left],
    gains: [],
  })

  for (const [area, table, who] of [
    ['silver', 'sankhya__notas', caio],
    ['silver', 'sankhya__notas', dora],
    ['silver', 'sankhya__nada', on.ana],
  ] as const) {
    const refused = await on.reach(area, table, 'estoque', who)
    assert.deepEqual([refused.statusCode, codeOf(refused)], [404, 'NOT_FOUND'], `${area} ${table}`)
  }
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
  // The model's own mark will go with it, so the move takes nobody's reading.
  assert.deepEqual((await on.reach('gold', 'venda', 'metas')).json(), { loses: [], gains: [] })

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
    ['silver', 'sankhya__notas', 'nao_existe', 404, 'NOT_FOUND'],
    ['gold', 'venda', 'a'.repeat(57), 422, 'LAKE_TABLE_NAME_TOO_LONG'],
    ['gold', 'venda', 'metas', 409, 'LAKE_TABLE_NAME_TAKEN'],
  ] as const) {
    // The read before the move answers what the move answers.
    for (const refused of [await on.reach(area, table, into), await on.move(area, table, into)])
      assert.deepEqual([refused.statusCode, codeOf(refused)], [status, code], `${area} ${table}`)
  }
  // A name the area does not hold: the read finds no table, and the move's table is not there.
  for (const [area, table] of [
    ['silver', 'sankhya__vendedores'],
    ['gold', 'nada'],
  ] as const) {
    const read = await on.reach(area, table, 'vendas')
    const moved = await on.move(area, table, 'vendas')
    assert.deepEqual([codeOf(read), codeOf(moved)], ['NOT_FOUND', 'WRITE_STALE'], table)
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

  for (const answered of [
    await on.reach('silver', 'sankhya__notas', 'vendas'),
    await on.move('silver', 'sankhya__notas', 'vendas'),
  ]) {
    const refused = refusalOf(answered)
    assert.deepEqual(
      [refused.status, refused.code, refused.table],
      [409, 'LAKE_TABLE_MOVE_UNREWRITABLE', 'gold.venda'],
    )
  }
  assert.deepEqual(await on.record(), before)
  assert.equal(on.renames(), 0)
})

test('um lago de receita antiga não recebe a troca', async (t) => {
  const on = await moveOn(t)
  await on.folder('silver', 'vendas')
  await on.rows(`update lake.company_lake set template = repeat('0', 64)`)

  for (const refused of [
    await on.reach('silver', 'sankhya__notas', 'vendas'),
    await on.move('silver', 'sankhya__notas', 'vendas'),
  ])
    assert.deepEqual([refused.statusCode, codeOf(refused)], [409, 'LAKE_NOT_READY'])
  assert.equal(on.renames(), 0)
})

test('com um tratamento rodando a troca espera', async (t) => {
  const on = await moveOn(t)
  await on.folder('silver', 'vendas')
  await on.markCopiedWithoutRun('sankhya__notas', 'sankhya__parceiros')
  assert.equal((await on.treatNow()).statusCode, 202)

  for (const refused of [
    await on.reach('silver', 'sankhya__notas', 'vendas'),
    await on.move('silver', 'sankhya__notas', 'vendas'),
  ])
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
