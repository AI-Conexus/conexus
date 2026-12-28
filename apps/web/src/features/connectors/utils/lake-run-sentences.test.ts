import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { LakeRun } from '@conexus/contracts'
import { LAKE_RUN_FAILURE_CODES, LakeRunId } from '@conexus/contracts'
import { runFailureText } from './lake-run-sentences.ts'

type Failed = Extract<LakeRun, { outcome: 'ERROR' }>

function failed(code: Failed['code'], retryAt: string | null = null): Failed {
  return {
    id: LakeRunId.parse('00000000-0000-4000-8000-000000000001'),
    startedAt: '2026-12-17T10:00:00.000Z',
    endedAt: '2026-12-17T10:01:00.000Z',
    whole: true,
    attempt: 1,
    read: 0,
    written: 0,
    machine: null,
    outcome: 'ERROR',
    code,
    failedTable: null,
    hiddenTable: false,
    system: null,
    changedColumn: null,
    retryAt,
  }
}

test('a ponte desligada e a conexão caída dizem o que houve, e que a próxima rodada tenta de novo', () => {
  assert.equal(
    runFailureText(failed('COPY_SOURCE_BRIDGE_OFFLINE'), 'PostgreSQL'),
    'A ponte da empresa está desligada. A próxima execução tenta de novo.',
  )
  assert.equal(
    runFailureText(failed('COPY_SOURCE_CONNECTION_DROPPED'), 'PostgreSQL'),
    'A conexão com PostgreSQL caiu no meio da leitura. A próxima execução tenta de novo.',
  )
})

test('a nova tentativa marcada diz a hora, nos dois códigos que o Hub tenta de novo', () => {
  for (const code of ['COPY_SOURCE_BRIDGE_OFFLINE', 'COPY_SOURCE_CONNECTION_DROPPED'] as const)
    assert.match(
      runFailureText(failed(code, '2026-12-17T10:04:00.000Z'), 'PostgreSQL'),
      /\. O Conexus tenta de novo às \d{2}:\d{2}\.$/,
    )
})

function said(code: Failed['code']): string {
  return runFailureText(failed(code), 'PostgreSQL')
}

test('cada recusa do banco ou da ponte tem a sua frase', () => {
  assert.equal(said('COPY_SOURCE_LOGIN_REFUSED'), 'O banco recusou o usuário ou a senha.')
  assert.equal(said('COPY_SOURCE_TLS_REFUSED'), 'O banco não aceitou conexão cifrada (TLS).')
  assert.equal(said('COPY_SOURCE_NOTHING_READABLE'), 'O usuário não pode ler nenhuma tabela.')
  assert.equal(
    said('COPY_SOURCE_ADDRESS_REFUSED'),
    'Este endereço não é público. Use o endereço do banco na internet.',
  )
  assert.equal(
    said('COPY_SOURCE_BRIDGE_REFUSED'),
    'A Cloudflare recusou a credencial desta ligação. Apague a ligação e ligue de novo.',
  )
})

test('nenhum código de falha mostra a chave da frase', () => {
  for (const code of LAKE_RUN_FAILURE_CODES)
    assert.doesNotMatch(runFailureText(failed(code), 'PostgreSQL'), /^connectors:|^failure\./)
})
