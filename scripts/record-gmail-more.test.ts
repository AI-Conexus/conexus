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

test('dois valores reais diferentes nunca viram o mesmo inventado, em nenhuma chave', () => {
  const real = {
    historyId: '9000900',
    messages: [
      { id: '18c2fab01', threadId: '18c2fab01', historyId: '9000600' },
      { id: '18c2fab02', threadId: '18c2fab03', historyId: '18c2fab04' },
      { id: '3', threadId: '4', historyId: '5', attachmentId: '6' },
    ],
    nextPageToken: '2',
    email: 'a@exemplo.org',
    sub: '1',
    name: 'Zuleica',
    filename: 'a.pdf',
    labels: [{ id: 'Label_1', name: 'Label_2' }],
    history: [{ id: '9000700', messages: [{ id: '18c2fab05', threadId: '18c2fab06' }] }],
  }
  const [one, two] = swappedGmailSession(
    [
      file('a', real),
      file('b', { ...real, historyId: '7', messages: [{ historyId: '8', id: 'x' }] }),
    ],
    GMAIL,
  )
  for (const [input, output] of [
    [real, one?.body],
    [{ ...real, historyId: '7', messages: [{ historyId: '8', id: 'x' }] }, two?.body],
  ]) {
    const before = leavesOf(input)
    const after = leavesOf(output)
    assert.equal(before.length, after.length)
    const owner = new Map<string, string>()
    after.forEach((invented, at) => {
      const was = owner.get(invented)
      assert.ok(was === undefined || was === before[at], `${invented} stands for two real values`)
      owner.set(invented, before[at] ?? '')
    })
  }
})

function leavesOf(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(leavesOf)
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(leavesOf)
  return []
}

test('um historyId que não é número não toma o lugar de um que é', () => {
  // The first value met takes counter 1; the number 5 is the smallest, so its rank is 1 too.
  const real = {
    first: { historyId: '18c2fab04' },
    second: { historyId: '5' },
    last: { historyId: '9' },
  }
  const [one] = swappedGmailSession([file('a', real)], GMAIL)
  const before = leavesOf(real)
  const after = leavesOf(one?.body)
  assert.equal(new Set(after).size, new Set(before).size)
  const [hex = '', five = '', nine = ''] = after
  assert.ok(Number(five.slice(9)) < Number(nine.slice(9)), 'the order of 5 and 9')
  assert.notEqual(hex, five)
})
