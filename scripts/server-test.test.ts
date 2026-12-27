import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { SERVER_CONCURRENCY, SERVER_WIDE } from './server-shards.ts'
import { runsOf, statusOf } from './server-test.ts'

const SERVER = join(import.meta.dirname, '../apps/server')

test('os arquivos que mudam as roles do servidor inteiro rodam sozinhos, depois dos outros', () => {
  assert.deepEqual(
    runsOf([
      '--test-concurrency=3',
      'src/a.test.ts',
      'src/infra/database/migrate.test.ts',
      'src/b.test.ts',
    ]),
    [
      ['--test-concurrency=3', 'src/a.test.ts', 'src/b.test.ts'],
      ['--test-concurrency=3', '--test-concurrency=1', 'src/infra/database/migrate.test.ts'],
    ],
  )
})

test('uma fatia sem arquivo de um dos dois tipos faz uma chamada só, e sem arquivo nenhum é erro', () => {
  assert.deepEqual(runsOf(['src/a.test.ts']), [['src/a.test.ts']])
  assert.deepEqual(runsOf(['src/infra/database/isolation.test.ts']), [
    ['--test-concurrency=1', 'src/infra/database/isolation.test.ts'],
  ])
  assert.throws(() => runsOf(['--test-concurrency=3']), /no test file/)
})

test('uma chamada vermelha deixa o job vermelho, e a seguinte roda assim mesmo', () => {
  for (const statuses of [
    [1, 0],
    [0, 1],
  ]) {
    const ran: string[] = []
    const status = statusOf([['a'], ['b']], ([file = '']) => {
      ran.push(file)
      return statuses[ran.length - 1] ?? 0
    })
    assert.deepEqual([status, ran], [1, ['a', 'b']])
  }
})

test('a lista dos que rodam sozinhos aponta para arquivos que existem', () => {
  for (const file of SERVER_WIDE) assert.ok(existsSync(join(SERVER, file)), file)
})

test('o script de teste do servidor pede a concorrência que a contagem de fatias supõe', () => {
  const { scripts } = JSON.parse(readFileSync(join(SERVER, 'package.json'), 'utf8'))
  assert.match(
    scripts.test,
    new RegExp(`server-test\\.ts --test-concurrency=${SERVER_CONCURRENCY} `),
  )
})
