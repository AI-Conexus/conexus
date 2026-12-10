import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { codeOf } from '../identity/test-library.ts'
import { OF_NOTAS, pathOf, refusalOf, testOf, treatmentOn } from './test-treatment.ts'

const NOT_NULL = { id: 'sem_nulo', level: 'BLOCK', kind: 'NOT_NULL', column: 'nunota' } as const
const UNIQUE = { id: 'chave', level: 'WARN', kind: 'UNIQUE', columns: ['nunota'] } as const
const MATCH = {
  id: 'confere',
  level: 'WARN',
  kind: 'MATCH',
  measure: { kind: 'COUNT' },
  control: 'select count(*) from current.sankhya_notas',
} as const

function relation(table: string, layer = 'tratado') {
  return {
    id: 'existe',
    level: 'WARN',
    kind: 'RELATIONSHIP',
    column: 'codparc',
    to: { layer, table, column: 'codparc' },
  }
}

function control(text: string) {
  return { ...MATCH, control: text }
}

test('testes na versão: a versão guarda os testes e eles entram no hash; o mesmo SQL com outro teste é outra versão; sem testes o hash é o de sempre; a ligada não muda antes do sim', async (t) => {
  const on = await treatmentOn(t)
  const { id, version: first } = await on.proposed(OF_NOTAS)
  const legacy = createHash('sha256')
    .update(JSON.stringify({ sql: first.sql, inputs: first.inputs }))
    .digest('hex')
  assert.deepEqual(
    [first.tests, first.hash],
    [[], legacy],
    'a version with no tests keeps its hash',
  )
  await on.approved(id, first)

  const withNull = await on.changed(id, OF_NOTAS, undefined, [NOT_NULL])
  const withUnique = await on.changed(id, OF_NOTAS, undefined, [UNIQUE])
  const withBoth = await on.changed(id, OF_NOTAS, undefined, [NOT_NULL, MATCH])
  const none = await on.changed(id, OF_NOTAS)
  assert.deepEqual(
    [withNull.tests, withUnique.tests, withBoth.tests],
    [[NOT_NULL], [UNIQUE], [NOT_NULL, MATCH]],
  )
  const hashes = new Set([first.hash, withNull.hash, withUnique.hash, withBoth.hash])
  assert.equal(hashes.size, 4, 'another test is another hash')
  assert.equal(none.hash, first.hash, 'a version proposed again with no tests keeps the hash')
  assert.deepEqual(none.tests, [])

  const view = await on.read(id)
  assert.deepEqual(
    view.versions.map((version) => [version.number, version.tests.length]),
    [
      [5, 0],
      [4, 2],
      [3, 1],
      [2, 1],
      [1, 0],
    ],
  )
  assert.deepEqual(
    [view.active?.number, view.active?.tests],
    [1, []],
    'the active version waits for the yes',
  )
  const [stored] = await on.rows(`select tests from treatment.version where number = 4`)
  assert.deepEqual(stored, { tests: [NOT_NULL, MATCH] })
})

test('testes na versão: o modelo novo guarda os testes da versão 1', async (t) => {
  const on = await treatmentOn(t)
  const { version } = await on.proposed(OF_NOTAS, 'venda', [NOT_NULL, UNIQUE])
  assert.deepEqual(version.tests, [NOT_NULL, UNIQUE])
})

test('testes na versão: o ; no fim do controle sai antes de gravar, e o hash é o do que foi gravado', async (t) => {
  const on = await treatmentOn(t)
  const { id, version } = await on.proposed(OF_NOTAS, 'venda', [control(`${MATCH.control};`)])
  const next = await on.changed(id, OF_NOTAS, undefined, [NOT_NULL, control(`${MATCH.control};`)])
  for (const [saved, tests] of [
    [version, [MATCH]],
    [next, [NOT_NULL, MATCH]],
  ] as const) {
    assert.deepEqual(saved.tests, tests)
    const hash = createHash('sha256')
      .update(JSON.stringify({ sql: saved.sql, inputs: saved.inputs, tests }))
      .digest('hex')
    assert.equal(saved.hash, hash)
  }
})

test('testes na versão: cada recusa com o seu código e o índice do teste, sem gravar nada', async (t) => {
  const on = await treatmentOn(t)
  const venda = await on.proposed(OF_NOTAS)
  const before = await on.saved()
  for (const [tests, status, code, named] of [
    [
      [NOT_NULL, { ...UNIQUE, id: 'sem_nulo' }],
      422,
      'TREATMENT_TEST_INVALID',
      { test: 1, path: '/tests/1/id' },
    ],
    [
      [relation('sankhya_estoque')],
      422,
      'TREATMENT_INPUT_UNKNOWN',
      { table: 'tratado.sankhya_estoque' },
    ],
    [
      [NOT_NULL, relation('nada', 'negocio')],
      422,
      'TREATMENT_INPUT_UNKNOWN',
      { table: 'negocio.nada' },
    ],
    [
      [control('select *\nfrom (')],
      422,
      'TREATMENT_SQL_INVALID',
      { position: { line: 2, column: 7 }, test: 0 },
    ],
    [[control('delete from current.sankhya_notas')], 422, 'TREATMENT_SQL_NOT_A_QUERY', { test: 0 }],
    [
      [control('select count(*) from sankhya_notas')],
      422,
      'TREATMENT_INPUT_UNQUALIFIED',
      { table: 'sankhya_notas', test: 0 },
    ],
    [
      [NOT_NULL, control('select count(*) from tratado.sankhya_notas')],
      422,
      'TREATMENT_TEST_INVALID',
      { test: 1, path: '/tests/1/control' },
    ],
    [
      [control('select count(*) from current.sankhya_notas n join negocio.venda v on true')],
      422,
      'TREATMENT_TEST_INVALID',
      { test: 0, path: '/tests/0/control' },
    ],
  ] as const) {
    const label = JSON.stringify(tests)
    for (const response of [
      await on.propose(OF_NOTAS, 'nova', on.ana, 'Nova', tests),
      await on.change(venda.id, OF_NOTAS, on.ana, 'Vendas', tests),
    ]) {
      const refused = refusalOf(response)
      assert.deepEqual([refused.status, refused.code], [status, code], label)
      assert.equal(refused.table, 'table' in named ? named.table : undefined, label)
      assert.deepEqual(refused.position, 'position' in named ? named.position : undefined, label)
      assert.equal(testOf(response), 'test' in named ? named.test : undefined, label)
      assert.equal(pathOf(response), 'path' in named ? named.path : undefined, label)
    }
  }
  assert.deepEqual(await on.saved(), before)
})

test('testes na versão: o que o contrato da proposta não aceita é recusado antes de gravar, com o caminho do que recusou: coluna fora do padrão, __ no id, mais de 30 testes', async (t) => {
  const on = await treatmentOn(t)
  const venda = await on.proposed(OF_NOTAS)
  const before = await on.saved()
  const many = Array.from({ length: 31 }, (_, at) => ({ ...NOT_NULL, id: `teste_${at}` }))
  for (const [tests, path] of [
    [[{ ...NOT_NULL, column: 'Nunota' }], '/tests/0/column'],
    [[UNIQUE, { ...NOT_NULL, column: 'nunota; drop table x' }], '/tests/1/column'],
    [[UNIQUE, { ...NOT_NULL, id: 'sem__nulo' }], '/tests/1/id'],
    [many, '/tests'],
  ] as const) {
    for (const refused of [
      await on.propose(OF_NOTAS, 'nova', on.ana, 'Nova', tests),
      await on.change(venda.id, OF_NOTAS, on.ana, 'Vendas', tests),
    ]) {
      assert.deepEqual(
        [refused.statusCode, codeOf(refused), pathOf(refused)],
        [400, 'REQUEST_MALFORMED', path],
      )
      assert.ok(!refused.body.includes('drop table'), 'the path, never what was typed')
    }
  }
  assert.deepEqual(await on.saved(), before)
  const accepted = await on.propose(OF_NOTAS, 'trinta', on.ana, 'Trinta', many.slice(0, 30))
  assert.equal(accepted.statusCode, 201, accepted.body)
})
