import assert from 'node:assert/strict'
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import pg from 'pg'
import type { Lifetime } from '../infra/database/test-database-admin.ts'
import { mastraDoor } from '../infra/database/test-mastra-database.ts'
import { createCompanyDatabase } from '../modules/apps/postgres/test-company-postgres.ts'
import { createTestDatabase } from './test-database.ts'
import { templateNameOf, withDatabase } from './test-database-template.ts'
import { startHub } from './test-hub-process.ts'

function lifetime() {
  const cleanups: (() => Promise<void> | void)[] = []
  return {
    after: (cleanup: () => Promise<void> | void) => cleanups.push(cleanup),
    end: async () => {
      for (const cleanup of cleanups) await cleanup()
    },
  }
}

test('linha crua: um Hub iniciado que imprime fora do formato de registro falha o teste', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-raw-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const printsRaw = join(dir, 'prints-raw.mjs')
  writeFileSync(printsRaw, "process.stderr.write('# SERVER_ERROR: x\\n')\n")
  const hub = lifetime()
  const { exited, lines } = startHub(
    hub,
    { NODE_OPTIONS: `--import=${pathToFileURL(printsRaw)}` },
    ['migrate'],
  )
  assert.equal(await exited, 1)
  assert.equal(lines[0]?.msg, 'CONFIG_INVALID')
  await assert.rejects(hub.end(), /outside the log format/)
})

test('linha crua: um Hub iniciado que só escreve linhas de registro passa', async () => {
  const hub = lifetime()
  const { exited, lines } = startHub(hub, {}, ['migrate'])
  assert.equal(await exited, 1)
  assert.equal(lines[0]?.msg, 'CONFIG_INVALID')
  await hub.end()
})

test('linha crua: um Hub iniciado que escreve uma linha de registro com level aninhado passa', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-raw-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const printsNested = join(dir, 'prints-nested.mjs')
  const lines = [
    '{"level":30,"msg":"PROBE","err":{"level":"nested"}}',
    '{"level" : 30,"msg":"SPACED"}',
  ]
  writeFileSync(printsNested, `process.stderr.write(${JSON.stringify(`${lines.join('\n')}\n`)})\n`)
  const hub = lifetime()
  const { exited, lines: read } = startHub(
    hub,
    { NODE_OPTIONS: `--import=${pathToFileURL(printsNested)}` },
    ['migrate'],
  )
  assert.equal(await exited, 1)
  assert.equal(read[0]?.msg, 'PROBE')
  assert.equal(read[1]?.msg, 'SPACED')
  await hub.end()
})

test('modelo: uma migração mudada, acrescentada ou apagada leva a outro modelo', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'conexus-migrations-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  cpSync(join(import.meta.dirname, '..', '..', 'migrations'), folder, { recursive: true })
  const shipped = templateNameOf(folder)
  assert.equal(shipped, templateNameOf())
  assert.match(shipped, /^conexus_template_[0-9a-f]{12}$/)
  const [first] = readdirSync(folder).sort()
  assert.ok(first !== undefined)
  appendFileSync(join(folder, first, 'migration.sql'), '\n')
  const changed = templateNameOf(folder)
  mkdirSync(join(folder, '29991231235959_added'))
  writeFileSync(join(folder, '29991231235959_added', 'migration.sql'), 'select 1;\n')
  const added = templateNameOf(folder)
  rmSync(join(folder, first), { recursive: true })
  const removed = templateNameOf(folder)
  assert.equal(new Set([shipped, changed, added, removed]).size, 4)
})

test('modelo: outra versão do @mastra/pg leva a outro modelo, e a mesma versão ao mesmo', () => {
  assert.equal(templateNameOf(undefined, '1.38.0'), templateNameOf(undefined, '1.38.0'))
  assert.notEqual(templateNameOf(undefined, '1.38.0'), templateNameOf(undefined, '1.39.0'))
  assert.match(templateNameOf(undefined, '1.38.0'), /^conexus_template_[0-9a-f]{12}$/)
})

test('banco do Mastra: nasce do modelo com as tabelas feitas, de dono o login do Mastra (mastra_runtime)', async (t) => {
  const { mastraPool } = await createTestDatabase(t)
  const { rows } = await mastraPool.query(
    "select count(*)::int as tables, bool_and(tableowner = 'mastra_runtime') as owned from pg_tables where schemaname = 'mastra'",
  )
  assert.ok(rows[0].tables > 0, 'no Mastra table in a fresh database')
  assert.equal(rows[0].owned, true)
})

const databases = [
  ['createTestDatabase', async (t: Lifetime) => (await createTestDatabase(t)).ownerUrl],
  ['createCompanyDatabase', createCompanyDatabase],
] as const

for (const [maker, make] of databases)
  test(`banco de ${maker}: o que o teste registra depois dele fecha antes de ele ser apagado, e uma conexão aberta não deixa o apagar recusar`, async (t) => {
    let name = ''
    let server: pg.Client | undefined
    let held: pg.Client | undefined
    try {
      await t.test('um teste cujo gancho fecha uma conexão ao banco', async (inner) => {
        const url = await make(inner)
        name = new URL(url.reveal()).pathname.slice(1)
        server = new pg.Client({ connectionString: withDatabase(url, 'postgres').reveal() })
        await server.connect()
        const open = new pg.Client({ connectionString: url.reveal() })
        held = open
        await open.connect()
        inner.after(async () => {
          const present = await server?.query('select 1 from pg_database where datname = $1', [
            name,
          ])
          assert.equal(present?.rowCount, 1)
          await open.end()
        })
      })
      const left = await server?.query('select 1 from pg_database where datname like $1', [
        `${name}%`,
      ])
      assert.equal(left?.rowCount, 0)
    } finally {
      await held?.end().catch(() => undefined)
      await server?.end()
    }
  })

test('porta do Mastra: o cliente destruído leva junto a ligação ao Postgres, que não segura mais o banco', async (t) => {
  const test = await createTestDatabase(t)
  const server = new pg.Client({
    connectionString: withDatabase(test.ownerUrl, 'postgres').reveal(),
  })
  await server.connect()
  t.after(() => server.end())
  const door = await mastraDoor(test.mastraUrl, 'SILENT')
  await door.open()
  const client = new pg.Client({ connectionString: door.address })
  client.on('error', () => undefined)
  await client.connect()
  const database = new URL(test.mastraUrl.reveal()).pathname.slice(1)
  async function sessions() {
    const found = await server.query('select 1 from pg_stat_activity where datname = $1', [
      database,
    ])
    return found.rowCount
  }
  assert.equal(await sessions(), 1)
  await door.close()
  const deadline = Date.now() + 3_000
  while ((await sessions()) !== 0 && Date.now() < deadline) await setTimeout(50)
  assert.equal(await sessions(), 0)
})
