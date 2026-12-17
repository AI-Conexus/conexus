import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DATABASE_DIALECTS, TEXT_LANGUAGES } from '@conexus/connector-sdk'
import { logoProblems } from '@conexus/connector-sdk/testing'
import { CONNECTORS, DATABASES, databaseOf, sourceOfConnector } from '../index.ts'

test('PostgreSQL is in the package index with its name, category and summary in both languages', () => {
  const found = databaseOf('postgresql')
  assert.ok(found)
  assert.equal(DATABASES.includes(found), true)
  assert.equal(found.family, 'DATABASE')
  assert.equal(found.name, 'PostgreSQL')
  for (const language of TEXT_LANGUAGES) {
    assert.notEqual(found.category[language].trim(), '', `category.${language}`)
    assert.notEqual(found.summary[language].trim(), '', `summary.${language}`)
  }
  assert.deepEqual(found.category, { 'pt-BR': 'Banco de dados', en: 'Database' })
})

test('its dialect and its default port are owned by the declaration', () => {
  const found = databaseOf('postgresql')
  assert.ok(found)
  assert.equal(found.defaultPort, 5432)
  assert.equal(DATABASE_DIALECTS.includes(found.dialect), true)
  assert.equal(found.dialect, 'postgresql+psycopg')
})

test('its fields speak both languages, keep the password masked and its logo is a safe square symbol', () => {
  const found = databaseOf('postgresql')
  assert.ok(found)
  assert.deepEqual(Object.keys(found.fields), ['host', 'port', 'database', 'user', 'password'])
  for (const [name, { label, help, visible }] of Object.entries(found.fields)) {
    for (const language of TEXT_LANGUAGES) {
      assert.notEqual(label[language].trim(), '', `${name}.label.${language}`)
      assert.notEqual(help.text[language].trim(), '', `${name}.help.${language}`)
    }
    assert.equal(visible, name !== 'password', name)
  }
  assert.deepEqual(logoProblems(found.logo), [])
})

test('the credential of PostgreSQL defaults the port to 5432 and refuses a bad host', () => {
  const found = databaseOf('postgresql')
  assert.ok(found)
  const login = { host: 'db.example.com', database: 'dados', user: 'leitura', password: 'x' }
  assert.equal(found.credential.parse(login).port, '5432')
  assert.equal(found.credential.parse({ ...login, port: '6432' }).port, '6432')
  assert.equal(found.credential.safeParse({ ...login, host: 'db.example.com:5432' }).success, false)
})

test('a connection finds its source whichever family it is of, and no id is in both lists', () => {
  assert.equal(sourceOfConnector('postgresql'), databaseOf('postgresql'))
  const [first] = CONNECTORS
  assert.ok(first)
  assert.equal(sourceOfConnector(first.id), first)
  assert.equal(databaseOf(first.id), undefined)
  assert.equal(sourceOfConnector('PostgreSQL'), undefined)
  assert.equal(sourceOfConnector('nope'), undefined)
  const ids = [...CONNECTORS, ...DATABASES].map(({ id }) => id)
  assert.equal(new Set(ids).size, ids.length)
})
