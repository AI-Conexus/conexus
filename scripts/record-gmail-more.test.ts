import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openedViews } from './record-gmail-leaks.ts'
import { swappedGmailSession } from './record-gmail-swap.ts'

const GMAIL = { id: 'gmail', name: 'Gmail' }

function file(name: string, body: unknown, status = 200) {
  return {
    case: name,
    method: 'GET',
    path: '/gmail/v1/users/me/messages',
    query: {},
    status,
    body,
    recordedAt: '2026-12-12',
  }
}

function swap(body: unknown) {
  return swappedGmailSession([file('x', body)], GMAIL)[0]?.body
}

function leaks(body: unknown, real: string[]) {
  const opened = openedViews(JSON.stringify(body)).join('\n').toLowerCase()
  return real.filter((one) => opened.includes(one.toLowerCase()))
}

test('um Date que não é uma data, e um Content-Type sem tipo, saem inventados', () => {
  const swapped = swap({
    payload: {
      headers: [
        { name: 'Date', value: 'Davi Fundador em 7 de dezembro' },
        { name: 'Content-Type', value: 'Boleto Ana Silva' },
      ],
    },
  })
  assert.deepEqual(leaks(swapped, ['Davi', 'Fundador', 'dezembro', 'Boleto', 'Silva']), [])
})

test('rótulos do sistema ficam, o de usuário sai trocado, e a cota fica com a espera que o Google escreve', () => {
  const [labels, quota] = swappedGmailSession(
    [
      file('rotulos', {
        labels: [
          { id: 'INBOX', name: 'INBOX', type: 'system' },
          { id: 'Label_1', name: 'Clientes Ana Silva', type: 'user' },
        ],
      }),
      file(
        'recusa-cota',
        {
          error: {
            code: 429,
            message: 'User-rate limit exceeded. Retry after 2026-12-12T10:00:00.000Z',
            errors: [{ reason: 'rateLimitExceeded' }],
          },
        },
        429,
      ),
    ],
    GMAIL,
  )
  const text = JSON.stringify(labels?.body)
  assert.ok(text.includes('"id":"INBOX","name":"INBOX","type":"system"'))
  assert.deepEqual(leaks(labels?.body, ['Clientes', 'Ana', 'Silva', 'Label_1']), [])
  assert.ok(JSON.stringify(quota?.body).includes('Retry after 2026-12-12T10:00:00.000Z'))
})
