import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import type { TestContext } from 'node:test'
import { test } from 'node:test'

const SCRIPT = resolve(import.meta.dirname, '../infra/first-person.sh')

const STUB_DOCKER = `#!/bin/bash
echo "$*" >> "$CALLS.all"
printf '%s\\n' "$@" "HUB_IMAGE=\${HUB_IMAGE:-}" "HUB_E2B_TEMPLATE=\${HUB_E2B_TEMPLATE:-}" > "$CALLS"
case "$*" in
  *" ps --quiet hub") echo "\${STUB_RUNNING_ID:-}" ;;
  "inspect --format {{.Config.Image}}"*) echo "hub@sha256:live" ;;
  "inspect "*) printf 'PATH=/usr/bin\\nHUB_E2B_TEMPLATE=conexus-builder:5a2ae2be\\n' ;;
  *" run --rm --no-deps -T hub "*) echo "LINK-FOR-TERMINAL"; echo '{"msg":"FIRST_PERSON_LINK_GIVEN"}' >&2; exit "\${STUB_STATUS:-0}" ;;
esac
`

function runScript(
  t: TestContext,
  stub: { running: boolean; status: number },
  environment: string | null = 'production',
) {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-first-person-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'bin'))
  writeFileSync(join(dir, 'bin', 'docker'), STUB_DOCKER)
  chmodSync(join(dir, 'bin', 'docker'), 0o755)
  const env = {
    ...(environment === null ? {} : { CONEXUS_ENV: environment }),
    PATH: `${join(dir, 'bin')}${delimiter}/usr/bin${delimiter}/bin`,
    CALLS: join(dir, 'calls'),
    STUB_RUNNING_ID: stub.running ? 'container-id' : '',
    STUB_STATUS: String(stub.status),
  }
  const result = spawnSync('bash', [SCRIPT, 'Ana "$(touch pwned)" Lima', 'ana@example.test'], {
    cwd: dir,
    env,
    encoding: 'utf8',
  })
  const calls = stub.running ? readFileSync(join(dir, 'calls'), 'utf8') : ''
  const all = join(dir, 'calls.all')
  const log = existsSync(all) ? readFileSync(all, 'utf8').split('\n').filter(Boolean) : []
  return { result, calls, dir, log }
}

test('a primeira pessoa: o link vai só ao terminal, o nome e o e-mail entram como argumentos inteiros', (t) => {
  const { result, calls, dir } = runScript(t, { running: true, status: 0 })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout, 'LINK-FOR-TERMINAL\n')
  assert.doesNotMatch(result.stderr, /LINK-FOR-TERMINAL/)
  assert.ok(
    calls.includes('\n--name\nAna "$(touch pwned)" Lima\n--email\nana@example.test\n'),
    calls,
  )
  assert.ok(calls.includes('\n--summary\n/dev/stdout\n'), calls)
  // Compose reads the whole file: the run names the running Hub's image and template.
  assert.ok(
    calls.endsWith('\nHUB_IMAGE=hub@sha256:live\nHUB_E2B_TEMPLATE=conexus-builder:5a2ae2be\n'),
    calls,
  )
  assert.equal(existsSync(join(dir, 'pwned')), false)
})

test('a primeira pessoa: sai com 1 quando o comando sai com 1, e sem Hub no ar', (t) => {
  assert.equal(runScript(t, { running: true, status: 1 }).result.status, 1)
  const idle = runScript(t, { running: false, status: 0 })
  assert.equal(idle.result.status, 1)
  assert.match(idle.result.stderr, /no Hub is running/)
})

test('a primeira pessoa: com teste procura e usa só o Hub do projeto de teste', (t) => {
  const { result, log } = runScript(t, { running: true, status: 0 }, 'teste')
  assert.equal(result.status, 0, result.stderr)
  const compose = log.filter((call) => call.startsWith('compose '))
  assert.equal(compose.length, 2)
  for (const call of compose)
    assert.match(call, /^compose --file compose\.yaml --file compose\.teste\.yaml (ps|run) /)
})

test('a primeira pessoa: sem CONEXUS_ENV, ou com outro valor, recusa antes do Docker', (t) => {
  for (const environment of [null, 'staging']) {
    const { result, log } = runScript(t, { running: false, status: 0 }, environment)
    assert.equal(result.status, 1)
    assert.equal(
      result.stderr,
      `unknown CONEXUS_ENV: ${environment ?? ''}; set production or teste\n`,
    )
    assert.deepEqual(log, [])
  }
})

test('nenhum workflow cria a primeira pessoa: a página de uma execução é pública', () => {
  const workflows = resolve(import.meta.dirname, '../.github/workflows')
  assert.equal(existsSync(join(workflows, 'first-person.yml')), false)
})
