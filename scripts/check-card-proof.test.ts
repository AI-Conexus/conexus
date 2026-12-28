import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { test } from 'node:test'
import type { Fixture } from './github-lab.ts'
import { runScript } from './github-lab.ts'

const SCRIPT = resolve(import.meta.dirname, 'check-card-proof.ts')
const PROOF = 'Proof passed: version `v0.24.138-1413-g091600f98`, https://teste.conexus.fun'
const card: NonNullable<Fixture['issue']> = {
  state: 'closed',
  state_reason: 'completed',
  body: 'Risk: full\n\nThe cartão.',
}

function run(comments: Fixture['comments'], issue = card) {
  const result = runScript(SCRIPT, ['--issue', '9'], { comments, issue, writers: ['closer'] })
  const reopened = result.calls.filter((call) => call[0] === 'issue' && call[1] === 'reopen')
  return { ...result, reopened }
}

test('reabre com um comentário o cartão de risco cheio fechado sem a linha da prova', () => {
  const result = run([['closer', 'QA of 1e7952228, on https://teste.conexus.fun: 1 PASS']])
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.reopened.length, 1)
  const [call = []] = result.reopened
  assert.equal(call[2], '9')
  const comment = call[call.indexOf('--comment') + 1] ?? ''
  assert.match(comment, /Proof passed: version/)
  assert.match(comment, /No Hub proof: <reason>/)
  assert.match(comment, /Sem prova no Hub, porque <reason>/)
})

test('deixa fechado o cartão com a linha da prova', () => {
  for (const line of [PROOF, 'Proof passed: version 4a723788b, https://teste.conexus.fun']) {
    const result = run([['closer', `Closing.\n\n${line}`]])
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(result.reopened, [], line)
  }
})

test('a linha citada, sem versão ou de quem não tem escrita não vale', () => {
  for (const [login, line] of [
    ['closer', `> ${PROOF}`],
    ['closer', 'Proof passed: version latest, https://teste.conexus.fun'],
    ['closer', 'Proof passed: version 4a723788b'],
    ['passer-by', PROOF],
  ] as const) {
    assert.equal(run([[login, line]]).reopened.length, 1, line)
  }
})

test('deixa fechado o cartão sem nada para abrir no Hub, com o motivo em uma linha', () => {
  for (const line of [
    'No Hub proof: the card changes only checks.',
    'Sem prova no Hub, porque o cartão é só de método.',
    '**Sem prova no Hub, porque** o cartão é só de método',
  ]) {
    const result = run([['closer', `Closing.\n\n${line}`]])
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(result.reopened, [], line)
  }
})

test('a linha do motivo vazia, citada ou de quem não tem escrita não vale', () => {
  for (const [login, line] of [
    ['closer', 'No Hub proof:'],
    ['closer', 'No Hub proof: <reason>'],
    ['closer', 'No Hub proof: .'],
    ['closer', 'Sem prova no Hub, porque'],
    ['closer', 'Sem prova no Hub, porque...'],
    ['closer', '> No Hub proof: only checks'],
    ['passer-by', 'No Hub proof: only checks'],
  ] as const) {
    assert.equal(run([[login, line]]).reopened.length, 1, line)
  }
})

test('não mexe em cartão de baixo risco, em issue sem Risk nem em fechado como não planejado', () => {
  for (const issue of [
    { ...card, body: 'Risk: low\n' },
    { ...card, body: 'A flaky test.' },
    { ...card, state_reason: 'not_planned' },
    { ...card, state: 'open' },
  ]) {
    assert.deepEqual(run([], issue).reopened, [], JSON.stringify(issue))
  }
})
