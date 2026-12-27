import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PersonId } from '@conexus/contracts'
import { readerAt } from '../../modules/access/test-principal.ts'
import {
  linkMercadoLivre,
  mercadoLivreOn,
  testOf,
} from '../../modules/connectors/test-connections.ts'
import { codeOf } from '../../platform/identity/test-library.ts'
import { withRoleLock } from '../../testing/test-database.ts'
import { call } from '../../testing/test-hub.ts'
import {
  DAILY,
  EXCLUIDAS,
  finished,
  lakeCopyOn,
  NOTAS,
  PARCEIROS,
  specOf,
} from './test-lake-copy.ts'

function point(value: string) {
  return { replication_key: 'dtalter', replication_key_value: value }
}

test('a lista de uma ligação de credencial exclusiva é indisponível, com o motivo', async (t) => {
  const on = await mercadoLivreOn(t)
  const linked = await linkMercadoLivre(on.hub, on.ana, on.companyId)
  assert.equal(linked.statusCode, 200, linked.body)
  const connection = String(Object(linked.json()).connection.id)
  const answered = await call(on.hub, on.ana, 'GET', `${on.base}/${connection}/lake-tables`)
  assert.equal(answered.statusCode, 200, answered.body)
  assert.deepEqual(Object(answered.json()).lake, {
    kind: 'UNAVAILABLE',
    reason: 'EXCLUSIVE_CREDENTIAL',
  })
  assert.deepEqual(Object(answered.json()).tables, [])
})

test('a segunda ligação: a sugestão leva o nome dela, e o nome repetido é recusado', async (t) => {
  const on = await lakeCopyOn(t)
  const first = await on.linked('Matriz')
  const second = await on.linked('Filial Sul')
  assert.equal((await on.put(first, { tables: [NOTAS], ...DAILY })).statusCode, 200)

  const view = on.viewOf(await on.get(second))
  const notas = view.tables.find((table) => table.source === 'TGFCAB')
  assert.deepEqual(notas?.copy, { kind: 'UNMARKED', suggested: 'sankhya__filial_sul_notas' })
  const parceiros = view.tables.find((table) => table.source === 'TGFPAR')
  assert.deepEqual(parceiros?.copy, { kind: 'UNMARKED', suggested: 'sankhya__parceiros' })

  const taken = await on.put(second, { tables: [NOTAS], ...DAILY })
  assert.deepEqual([taken.statusCode, codeOf(taken)], [409, 'COPY_NAME_TAKEN'])
  const named = await on.put(second, {
    tables: [{ source: 'TGFCAB', name: 'sankhya__filial_sul_notas' }],
    ...DAILY,
  })
  assert.equal(named.statusCode, 200, named.body)
  const [row] = await on.rows(`select count(*)::int as n from copies.lake_table`)
  assert.equal(row?.n, 4, 'a table and its list for each connection')
})

test('a tabela do lago fica fora do banco: nenhum esquema, login ou tabela na empresa, e nada no catálogo que o Assistente lê', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  function shape() {
    return on.rows(
      `select (select count(*) from information_schema.schemata)::int as schemas,
              (select count(*) from pg_roles where rolname !~ '^(app_|conexus_publish_)')::int as roles,
              (select count(*) from information_schema.tables where table_schema not in ('pg_catalog', 'information_schema'))::int as tables`,
    )
  }
  const neonBefore = on.hub.neon.calls.length
  // Other files plant a role for a moment under this lock, and both counts read the whole server's.
  const [hubBefore, hubAfter] = await withRoleLock(async () => {
    const [before] = await shape()
    assert.equal(
      (await on.put(connection, { tables: [NOTAS, PARCEIROS], ...DAILY })).statusCode,
      200,
    )
    await on.hub.lakeRuns.idle()
    const [after] = await shape()
    return [before, after]
  })
  assert.deepEqual(hubAfter, hubBefore, 'no schema, role or table appeared')
  assert.equal(on.hub.neon.calls.length, neonBefore, 'the companies databases were not asked for')

  const tested = await testOf(on.hub, on.ana, on.base, connection)
  assert.equal(tested.statusCode, 200, tested.body)
  const scope = readerAt({
    companyId: on.companyId,
    personId: PersonId.parse(on.ana.id),
    place: { kind: 'COMPANY' },
  })
  const described = JSON.stringify(await on.hub.data(scope, { thread: null }).describe())
  for (const word of ['sankhya__notas', 'sankhya__parceiros', 'lake_table', 'lake_copy'])
    assert.equal(described.includes(word), false, `${word} is not in the catalog`)
})

test('a skill com os nomes reais: só as marcadas, com o nome da empresa, a origem e "desde" onde a data limita', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  assert.equal((await testOf(on.hub, on.ana, on.base, connection)).statusCode, 200)
  const scope = readerAt({
    companyId: on.companyId,
    personId: PersonId.parse(on.ana.id),
    place: { kind: 'COMPANY' },
  })
  async function skill() {
    const found = (await on.hub.connectors.assistant.connections(scope)).find(
      (each) => each.connectionId === connection,
    )
    assert.ok(found !== undefined)
    return found.skill.content
  }
  assert.equal(
    (await skill()).includes('As tabelas no lago'),
    false,
    'nothing marked, nothing listed',
  )

  const clientes = { source: 'TGFPAR', name: 'sankhya__clientes' }
  const put = await on.put(connection, {
    tables: [NOTAS, clientes],
    interval: '24h',
    startDate: '2025-01-01',
  })
  assert.equal(put.statusCode, 200, put.body)
  const content = await skill()
  assert.ok(content.includes('Cada tabela traz só as linhas desta ligação.'))
  function line(name: string) {
    return content.split('\n').find((each) => each.startsWith(`- \`${name}\``))
  }
  const notas = line('sankhya__notas')
  assert.ok(notas?.includes('Origem: `TGFCAB`.') && notas.endsWith('Desde 2025-01-01.'), notas)
  const parceiros = line('sankhya__clientes')
  assert.ok(parceiros?.includes('Origem: `TGFPAR`.'), parceiros)
  assert.equal(parceiros?.includes('Desde'), false, 'a registry table is not limited by the date')
  assert.equal(content.includes('sankhya__produtos'), false, 'an unmarked table is not listed')
})

test('o ponto de parada sai: desmarcar tira o fluxo da tabela do arquivo da ligação, e o das outras fica', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  assert.equal((await on.put(connection, { tables: [NOTAS, PARCEIROS], ...DAILY })).statusCode, 200)
  await finished(on, connection, ['sankhya__notas', 'sankhya__parceiros'])
  const key = [
    `conexus-estado-${on.config.aws.account}-${on.config.aws.region}`,
    `${on.companyId}/${connection}/copia:tap-conexus-to-target-conexus/state.json`,
  ].join('/')
  const kept = { sankhya__notas: point('2026-11-20'), sankhya__parceiros: point('2026-11-21') }
  on.aws.putObject(key, JSON.stringify({ completed: { singer_state: { bookmarks: kept } } }))

  assert.equal((await on.put(connection, { tables: [PARCEIROS], ...DAILY })).statusCode, 200)
  const saved = Object(JSON.parse(on.aws.objects().get(key) ?? ''))
  assert.deepEqual(saved.completed.singer_state.bookmarks, {
    sankhya__parceiros: point('2026-11-21'),
  })

  const puts = on.aws.calls().filter((call) => call === 'PutObject')
  assert.equal((await on.put(connection, { tables: [PARCEIROS], ...DAILY })).statusCode, 200)
  assert.deepEqual(
    on.aws.calls().filter((call) => call === 'PutObject'),
    puts,
    'the same set writes nothing',
  )
})

test('ler tudo de novo tira o ponto de toda tabela marcada antes de iniciar a tarefa; Rodar agora não tira', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  assert.equal((await on.put(connection, { tables: [NOTAS, PARCEIROS], ...DAILY })).statusCode, 200)
  const names = ['sankhya__notas', 'sankhya__parceiros']
  await finished(on, connection, names)
  const key = [
    `conexus-estado-${on.config.aws.account}-${on.config.aws.region}`,
    `${on.companyId}/${connection}/copia:tap-conexus-to-target-conexus/state.json`,
  ].join('/')
  const kept = { sankhya__notas: point('2026-11-20'), sankhya__parceiros: point('2026-11-21') }
  on.aws.putObject(key, JSON.stringify({ completed: { singer_state: { bookmarks: kept } } }))
  function bookmarks() {
    return Object(JSON.parse(on.aws.objects().get(key) ?? '')).completed.singer_state.bookmarks
  }

  assert.equal((await on.run(connection)).statusCode, 202)
  await on.hub.lakeRuns.idle()
  assert.deepEqual(bookmarks(), kept)
  await finished(on, connection, names)
  const calls = on.aws.calls().length

  assert.equal((await on.run(connection, { whole: true })).statusCode, 202)
  await on.hub.lakeRuns.idle()
  assert.deepEqual(bookmarks(), {})
  const started = on.aws
    .calls()
    .slice(calls)
    .filter((call) => call === 'PutObject' || call === 'RunTask')
  assert.deepEqual(started, ['PutObject', 'PutObject', 'RunTask'])
})

test('ler tudo de novo sem a AWS tirar o ponto: a rodada fecha COPY_LAKE_UNAVAILABLE e a tarefa não inicia', async (t) => {
  const on = await lakeCopyOn(t, {
    tables: (real) => ({ ...real, forget: async () => ({ kind: 'NO_ANSWER' }) }),
  })
  const connection = await on.linked()
  assert.equal((await on.put(connection, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  await finished(on, connection, ['sankhya__notas'])
  const calls = on.aws.calls().length

  assert.equal((await on.run(connection, { whole: true })).statusCode, 202)
  await on.hub.lakeRuns.idle()
  const last = on.viewOf(await on.get(connection)).lastRun
  assert.equal(last?.outcome === 'ERROR' && last.code, 'COPY_LAKE_UNAVAILABLE')
  assert.equal(on.aws.calls().slice(calls).includes('RunTask'), false)
})

test('esvaziar no lago é só de quem gerencia as cópias', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  assert.equal(
    (await on.put(connection, { tables: [NOTAS, EXCLUIDAS, PARCEIROS], ...DAILY })).statusCode,
    200,
  )
  await finished(on, connection, [
    'sankhya__notas',
    'sankhya__notas_excluidas',
    'sankhya__parceiros',
  ])
  const calls = on.aws.calls().length

  const bia = await on.member('Bia', 'member')
  const refused = await on.run(connection, { mayEmpty: 'TGFPAR' }, bia)
  assert.deepEqual([refused.statusCode, codeOf(refused)], [404, 'NOT_FOUND'])
  await on.hub.lakeRuns.idle()
  assert.equal(on.aws.calls().slice(calls).includes('RunTask'), false)

  assert.equal((await on.run(connection, { mayEmpty: 'TGFPAR' })).statusCode, 202)
  await on.hub.lakeRuns.idle()
  const [round] = await on.rows(
    `select id from copies.lake_run where connection_id = $1 and ended_at is null`,
    [connection],
  )
  assert.deepEqual(
    specOf(on, round?.id).tables.map(({ source, mayEmpty }) => [source, mayEmpty ?? false]),
    [
      ['TGFCAB', false],
      ['TGFCAB_EXC', false],
      ['TGFPAR', true],
    ],
  )
})
