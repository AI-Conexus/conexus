import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { codeOf } from '../../../platform/identity/test-library.ts'
import { DAILY, finished, PARCEIROS } from '../ingestion/test-lake-copy.ts'
import { moveOn } from './test-table-move.ts'

const FOLDERS = ['aa', 'bb', 'cc']

/** A move's company whose next rename of the lake is followed by `after`, once. */
async function interrupted(t: TestContext) {
  const next: { after?: (() => Promise<void>) | undefined; silent?: boolean } = {}
  const on = await moveOn(t, {
    tables: (real) => ({
      ...real,
      async rename(...asked) {
        if (next.silent === true) return { kind: 'NO_ANSWER' }
        const answer = await real.rename(...asked)
        const after = next.after
        next.after = undefined
        await after?.()
        return answer
      },
    }),
  })
  for (const folder of FOLDERS) await on.folder('silver', folder)
  on.aws.seedTables('silver/sankhya__notas')
  const notas = await on.idOf('silver', 'sankhya__notas')
  /** The move dies after the lake renamed and before the Hub wrote. */
  async function stopped(folder: string) {
    next.after = () => Promise.reject(new Error('the process stops here'))
    const answered = await on.move('silver', 'sankhya__notas', folder)
    assert.equal(answered.statusCode, 500, answered.body)
    assert.deepEqual(on.silverInLake(), [`silver/${folder}__notas`])
    assert.equal(await on.silverNow(), 'sankhya__notas')
  }
  async function agrees(name: string) {
    assert.deepEqual([await on.silverNow(), on.silverInLake()], [name, [`silver/${name}`]])
    assert.deepEqual(await on.rows('select * from treatment.table_move'), [])
  }
  return { ...on, next, notas, stopped, agrees }
}

test('dois movimentos ao mesmo tempo: o Hub e o lago terminam com o mesmo nome', async (t) => {
  const on = await moveOn(t)
  for (const folder of FOLDERS) await on.folder('silver', folder)
  on.aws.seedTables('silver/sankhya__notas')

  for (let round = 1; round <= 30; round += 1) {
    const from = await on.silverNow()
    const seen = await on.idOf('silver', from)
    const [one = 'aa', two = 'bb'] = FOLDERS.filter((folder) => !from.startsWith(folder))
    const answers = await Promise.all(
      [one, two].map((folder) => on.move('silver', from, folder, on.ana, seen)),
    )
    const codes = answers.map((each) => (each.statusCode === 200 ? 'MOVED' : codeOf(each))).sort()
    assert.deepEqual(codes, ['MOVED', 'WRITE_STALE'], `round ${round}`)
    assert.deepEqual(on.silverInLake(), [`silver/${await on.silverNow()}`], `round ${round}`)
  }
})

test('o movimento que parou no meio termina quando a pessoa repete', async (t) => {
  const on = await interrupted(t)
  await on.stopped('bb')

  const again = await on.move('silver', 'sankhya__notas', 'bb', on.ana, on.notas)

  assert.equal(again.statusCode, 200, again.body)
  assert.equal(Object(again.json()).name, 'bb__notas')
  await on.agrees('bb__notas')
})

test('quem pede uma pasta diferente depois de um movimento parado termina aquele e é avisado', async (t) => {
  const on = await interrupted(t)
  await on.stopped('bb')

  const other = await on.move('silver', 'sankhya__notas', 'cc', on.ana, on.notas)

  assert.equal(codeOf(other), 'WRITE_STALE')
  // What the refused person now reads is what stands, and moving it works.
  await on.agrees('bb__notas')
  const now = await on.move('silver', 'bb__notas', 'cc', on.ana, on.notas)
  assert.equal(now.statusCode, 200, now.body)
  await on.agrees('cc__notas')
})

test('o início do Hub termina o movimento parado, e com a AWS calada a anotação fica', async (t) => {
  const on = await interrupted(t)
  await on.stopped('bb')

  on.next.silent = true
  await on.hub.treatment.sweepAll()
  assert.equal((await on.rows('select * from treatment.table_move')).length, 1)

  on.next.silent = false
  await on.hub.treatment.sweepAll()
  await on.agrees('bb__notas')
})

test('o movimento parado que não vale mais é desfeito no lago', async (t) => {
  const on = await interrupted(t)
  const venda = await on.proposed('select nunota from silver.sankhya__notas')
  await on.folder('gold', 'metas')
  on.aws.seedTables('gold/venda')
  on.next.after = () => Promise.reject(new Error('the process stops here'))
  assert.equal((await on.move('gold', 'venda', 'metas')).statusCode, 500)
  // The name the move was taking is given to another treatment before anyone ends it.
  await on.proposed('select nunota from silver.sankhya__notas', 'metas__venda')

  const again = await on.move('gold', 'venda', 'metas', on.ana, venda.id)

  assert.equal(codeOf(again), 'LAKE_TABLE_NAME_TAKEN')
  await on.hub.treatment.sweepAll()
  assert.deepEqual(
    on.aws.tables().filter((table) => table.startsWith('gold/')),
    ['gold/venda'],
  )
  assert.equal((await on.read(venda.id)).name, 'venda')
  assert.deepEqual(await on.rows('select * from treatment.table_move'), [])
})

test('uma rodada que começa no meio do movimento constrói a tabela pelo nome novo', async (t) => {
  const on = await interrupted(t)
  let round: Promise<void> | undefined
  on.next.after = async () => {
    round = on.copyEnded()
    await new Promise((resolve) => setTimeout(resolve, 500))
  }

  await on.moved('silver', 'sankhya__notas', 'bb')
  await round

  const [run] = await on.treatRuns()
  const names: string[] = on.specIn(run?.id ?? '').models.map((model) => model.name)
  assert.ok(names.includes('silver__bb__notas'), names.join(' '))
  assert.ok(!names.includes('silver__sankhya__notas'), names.join(' '))
})

test('desmarcar no meio do movimento não deixa tabela sem dono no lago', async (t) => {
  const on = await interrupted(t)
  await on.copyEnded(['sankhya__notas', 'sankhya__parceiros'])
  for (const run of await on.treatRuns())
    await on.rows(`update treatment.run set ended_at = now(), state = 'DONE' where id = $1`, [
      run.id,
    ])
  let unmarked: ReturnType<typeof on.put> | undefined
  on.next.after = async () => {
    unmarked = on.put(on.connection, { tables: [PARCEIROS], ...DAILY })
    await new Promise((resolve) => setTimeout(resolve, 500))
  }

  await on.moved('silver', 'sankhya__notas', 'bb')

  assert.equal((await unmarked)?.statusCode, 200)
  assert.deepEqual(on.silverInLake(), [])
})

test('uma tela antiga não move outra tabela que ganhou o mesmo nome', async (t) => {
  const on = await moveOn(t)
  for (const folder of ['metas', 'outra']) await on.folder('gold', folder)
  const old = await on.proposed('select nunota from silver.sankhya__notas')
  on.aws.seedTables('gold/venda')
  await on.moved('gold', 'venda', 'metas')
  const fresh = await on.proposed('select codparc from silver.sankhya__notas')

  const answered = await on.move('gold', 'venda', 'outra', on.ana, old.id)

  assert.equal(codeOf(answered), 'WRITE_STALE')
  assert.deepEqual(
    [(await on.read(old.id)).name, (await on.read(fresh.id)).name],
    ['metas__venda', 'venda'],
  )
})

test('o nome de uma tabela que espera remoção segue ocupado: mover para ele é recusado e nada trava', async (t) => {
  const aws = { silent: false }
  const on = await moveOn(t, {
    tables: (real) => ({
      ...real,
      forget: async (...asked) => (aws.silent ? { kind: 'NO_ANSWER' } : real.forget(...asked)),
    }),
  })
  await on.folder('silver', 'aa')
  on.aws.seedTables('silver/sankhya__notas')
  const filial = await on.linked('Filial')
  const notas = { source: 'TGFCAB', name: 'sankhya__filial__notas' }
  const parceiros = { source: 'TGFPAR', name: 'sankhya__filial__parceiros' }
  on.viewOf(await on.put(filial, { tables: [notas, parceiros], ...DAILY }))
  await finished(on, filial, [
    'sankhya__filial__notas',
    'sankhya__filial__notas_excluidas',
    'sankhya__filial__parceiros',
  ])
  await on.rows(`update treatment.run set ended_at = now(), state = 'DONE' where ended_at is null`)
  await on.moved('silver', 'sankhya__filial__notas', 'aa')
  aws.silent = true
  assert.equal(codeOf(await on.put(filial, { tables: [parceiros] })), 'COPY_AWS_UNAVAILABLE')

  const refused = await on.move('silver', 'sankhya__notas', 'aa')

  assert.deepEqual([refused.statusCode, codeOf(refused)], [409, 'LAKE_TABLE_NAME_TAKEN'])
  assert.deepEqual(await on.rows('select * from treatment.table_move'), [])
  assert.equal(await on.silverNow(), 'sankhya__notas')
  aws.silent = false
  on.viewOf(await on.put(filial, { tables: [parceiros] }))
  await on.moved('silver', 'sankhya__notas', 'aa')
})
