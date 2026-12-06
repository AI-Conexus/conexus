import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const SCRIPT = join(import.meta.dirname, '..', '..', 'scripts', 'test-company.ts')

/** What the command prints on a refusal keeps to the route, the status and the code. */
function assertKept(message: string, ...secrets: string[]) {
  for (const secret of secrets) assert.ok(!message.includes(secret), 'the message carries a secret')
}

test('arquivo de logins inválido: sai com 1 antes de chamar o Hub e mostra o que foi recusado, sem valores', () => {
  const folder = mkdtempSync(join(tmpdir(), 'test-company-'))
  const secret = 'segredo-x'
  const short = join(folder, 'short.json')
  const login = {
    operator: { email: 'ana@example.test', password: 'curta' },
    mailbox: 'voce@example.test',
  }
  writeFileSync(short, JSON.stringify({ ...login, password: 'senha-de-teste-1' }))
  const broken = join(folder, 'broken.json')
  writeFileSync(broken, `password = ${secret}`)
  const refused = spawnSync(process.execPath, [SCRIPT, short], { encoding: 'utf8' })
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /operator\.password/)
  assertKept(refused.stderr, 'curta', 'ana@example.test', 'senha-de-teste-1')
  const notJson = spawnSync(process.execPath, [SCRIPT, broken], { encoding: 'utf8' })
  assert.equal(notJson.status, 1)
  assert.ok(notJson.stderr.length > 0)
  assertKept(notJson.stderr, secret)
  const missing = spawnSync(process.execPath, [SCRIPT, join(folder, 'nao-existe.json')], {
    encoding: 'utf8',
  })
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /ENOENT/)
  assert.doesNotMatch(missing.stderr, /not JSON/)
  assertKept(missing.stderr, folder)
})
