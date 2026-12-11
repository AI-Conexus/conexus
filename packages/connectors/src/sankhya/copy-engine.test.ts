import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sourceServed } from '@conexus/connector-sdk'
import { tableReachOf } from '@conexus/connector-sdk/testing'
import { sankhyaFake } from '../testing.ts'
import { sankhya } from './definition.ts'
import type { SankhyaFake } from './fake.ts'

const SQL_SERVER = {
  kind: 'NOT_SERVED',
  reason: 'SQL_SERVER',
  text: {
    'pt-BR': 'Este Sankhya roda em SQL Server; a cópia lê só Oracle 12c ou mais novo.',
    en: 'This Sankhya runs on SQL Server; the copy reads only Oracle 12c or later.',
  },
}

const ORACLE_BEFORE_12C = {
  kind: 'NOT_SERVED',
  reason: 'ORACLE_BEFORE_12C',
  text: {
    'pt-BR': 'Este Sankhya roda num Oracle anterior ao 12c; a cópia lê só Oracle 12c ou mais novo.',
    en: 'This Sankhya runs on an Oracle older than 12c; the copy reads only Oracle 12c or later.',
  },
}

/** What the connector concludes of the double, and the calls it took after the login. */
async function asked(set: (fake: SankhyaFake) => void) {
  const fake = sankhyaFake()
  const reach = await tableReachOf(sankhya, fake)
  set(fake)
  let calls = 0
  const served = await sourceServed({
    ...reach,
    send: (request, how) => {
      calls += 1
      return reach.send(request, how)
    },
  })
  return { served, calls }
}

test('Oracle 12c ou mais novo é servido na primeira pergunta', async () => {
  assert.deepEqual(await asked(() => undefined), { served: { kind: 'SERVED' }, calls: 1 })
})

test('SQL Server não é servido, e a segunda pergunta diz por quê', async () => {
  const answered = await asked((fake) => {
    fake.switches.engine = 'SQL_SERVER'
  })
  assert.deepEqual(answered, { served: SQL_SERVER, calls: 2 })
})

test('Oracle anterior ao 12c não é servido, e a terceira pergunta lê a versão', async () => {
  const answered = await asked((fake) => {
    fake.switches.engine = 'ORACLE_11G'
  })
  assert.deepEqual(answered, { served: ORACLE_BEFORE_12C, calls: 3 })
})

test('um Oracle novo que recusou uma pergunta não vira antigo: a versão lida é 19c, ou a própria 12c', async () => {
  for (const version of [null, '12.2.0.1.0']) {
    const answered = await asked((fake) => {
      fake.switches.refusedReads = 1
      fake.switches.oracleVersions = version === null ? null : [version]
    })
    assert.deepEqual(answered, { served: { kind: 'UNKNOWN' }, calls: 3 }, String(version))
  }
})

test('um Oracle 11g cuja versão não se lê não é dado como antigo', async () => {
  const answered = await asked((fake) => {
    fake.switches.engine = 'ORACLE_11G'
    fake.switches.refusedReads = 3
  })
  assert.deepEqual(answered, { served: { kind: 'UNKNOWN' }, calls: 3 })
})

test('um banco cujo @@VERSION não diz Microsoft SQL Server não é dado como SQL Server', async () => {
  const answered = await asked((fake) => {
    fake.switches.engine = 'SQL_SERVER'
    fake.switches.sqlServerVersion = 'Another database 1.0 (invented)'
  })
  assert.deepEqual(answered, { served: { kind: 'UNKNOWN' }, calls: 3 })
})

test('com versões de antes e de depois do 12c na mesma resposta, o Oracle não é dado como antigo', async () => {
  const answered = await asked((fake) => {
    fake.switches.refusedReads = 1
    fake.switches.oracleVersions = ['11.2.0.4.0', '19.0.0.0.0']
  })
  assert.deepEqual(answered, { served: { kind: 'UNKNOWN' }, calls: 3 })
})

test('com tudo recusado, não se sabe', async () => {
  const answered = await asked((fake) => {
    fake.switches.refuse.add('consultar')
  })
  assert.deepEqual(answered, { served: { kind: 'UNKNOWN' }, calls: 3 })
})

test('com o login recusado, a primeira pergunta encerra sem concluir', async () => {
  // The token ends, and the session that would open another is refused its login.
  const answered = await asked((fake) => fake.expireTokens())
  assert.deepEqual(answered, { served: { kind: 'UNKNOWN' }, calls: 1 })
})
