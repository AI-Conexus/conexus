import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defineDatabaseSource } from '@conexus/connector-sdk'

function field(name: string, maxLength = 63) {
  return {
    label: { 'pt-BR': name, en: name },
    maxLength,
    help: { text: { 'pt-BR': name, en: name }, url: 'https://example.invalid/help' as const },
    visible: true,
  }
}
const FIELDS = {
  host: field('host', 253),
  port: field('port', 5),
  database: field('database'),
  user: field('user'),
  password: field('password', 256),
}
const BASE = {
  id: 'biblioteca',
  name: 'Biblioteca',
  version: '0.1.0' as const,
  category: 'database' as const,
  summary: { 'pt-BR': 'Um banco inventado', en: 'An invented database' },
  logo: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>',
  dialect: 'postgresql+psycopg' as const,
  defaultPort: 5432,
  fields: FIELDS,
}
const LOGIN = { host: 'db.example.com', database: 'dados', user: 'leitura', password: 'segredo' }

test('a source of its own is frozen and says it is of the database family', () => {
  const source = defineDatabaseSource(BASE)
  assert.equal(source.family, 'DATABASE')
  assert.equal(source.id, 'biblioteca')
  assert.ok(Object.isFrozen(source))
})

test('a port out of range is refused, in the declaration', () => {
  for (const defaultPort of [0, 65536, -1, 5432.5, Number.NaN, 1433e3])
    assert.throws(
      () => defineDatabaseSource({ ...BASE, defaultPort }),
      /Port out of range in biblioteca/,
      String(defaultPort),
    )
  for (const defaultPort of [1, 1433, 65535])
    assert.equal(defineDatabaseSource({ ...BASE, defaultPort }).defaultPort, defaultPort)
})

test('a version that is not three numbers is refused', () => {
  // @ts-expect-error a version that is not three numbers does not type-check either
  assert.throws(() => defineDatabaseSource({ ...BASE, version: '1.0' }))
})

test('a dialect off the list is refused', () => {
  assert.throws(
    () =>
      defineDatabaseSource({
        ...BASE,
        ...JSON.parse('{"dialect":"mssql+pyodbc"}'),
      }),
    /Dialect not supported in biblioteca: mssql\+pyodbc/,
  )
})

test('a text empty in one of the two languages is refused, naming the field', () => {
  assert.throws(
    // @ts-expect-error a type off the list does not compile either
    () => defineDatabaseSource({ ...BASE, category: 'outros' }),
    /Unknown category in biblioteca: "outros"$/,
  )
  assert.throws(
    () => defineDatabaseSource({ ...BASE, summary: { 'pt-BR': ' ', en: 'A database' } }),
    /biblioteca: summary\.pt-BR$/,
  )
  const label = { 'pt-BR': 'Senha', en: '' }
  assert.throws(
    () =>
      defineDatabaseSource({
        ...BASE,
        fields: { ...FIELDS, password: { ...FIELDS.password, label } },
      }),
    /biblioteca: fields\.password\.label\.en$/,
  )
  const help = { ...FIELDS.host.help, text: { 'pt-BR': '', en: 'The server' } }
  assert.throws(
    () => defineDatabaseSource({ ...BASE, fields: { ...FIELDS, host: { ...FIELDS.host, help } } }),
    /biblioteca: fields\.host\.help\.text\.pt-BR$/,
  )
})

test('the credential reads the pasted fields and refuses an address that is not a host name or an IPv4', () => {
  const { credential } = defineDatabaseSource(BASE)
  assert.equal(credential.safeParse(LOGIN).success, true)
  assert.equal(credential.safeParse({ ...LOGIN, host: '203.0.113.7' }).success, true)
  assert.equal(credential.safeParse({ ...LOGIN, host: '10.0.0.5' }).success, true)
  for (const host of ['db.x:5432', 'a,b', '/tmp', 'db x', 'db.x/', '-h', '', ' ', 'a\nb', '[::1]'])
    assert.equal(credential.safeParse({ ...LOGIN, host }).success, false, JSON.stringify(host))
})

test('the credential takes the declaration port when none is typed, and the one typed when it is in range', () => {
  const { credential } = defineDatabaseSource({ ...BASE, defaultPort: 6543 })
  assert.deepEqual(credential.parse(LOGIN), { ...LOGIN, port: '6543' })
  assert.deepEqual(credential.parse({ ...LOGIN, port: '5433' }), { ...LOGIN, port: '5433' })
  assert.equal(credential.parse({ ...LOGIN, port: '65535' }).port, '65535')
  for (const port of ['0', '65536', '-1', '54.3', 'abc', '', ' 5432', '05432', '1e3'])
    assert.equal(credential.safeParse({ ...LOGIN, port }).success, false, JSON.stringify(port))
})

test('the credential is strict: a missing field, an empty one, a line break or an extra field is refused', () => {
  const { credential } = defineDatabaseSource(BASE)
  for (const field of ['host', 'database', 'user', 'password'] as const) {
    const { [field]: _left, ...without } = LOGIN
    assert.equal(credential.safeParse(without).success, false, `without ${field}`)
    assert.equal(credential.safeParse({ ...LOGIN, [field]: '' }).success, false, `empty ${field}`)
  }
  assert.equal(credential.safeParse({ ...LOGIN, password: 'a\nb' }).success, false)
  assert.equal(credential.safeParse({ ...LOGIN, password: 'x'.repeat(257) }).success, false)
  assert.equal(credential.safeParse({ ...LOGIN, sslmode: 'disable' }).success, false)
})
