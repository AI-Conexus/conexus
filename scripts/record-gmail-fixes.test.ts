// Fixes the real session of 2026-12-19 asked of the swap (invented name "Zuleica").
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { z } from 'zod'
import { openedViews } from './record-gmail-leaks.ts'
import { assertKnownRefusal } from './record-gmail-refusals.ts'
import { swappedGmailSession } from './record-gmail-swap.ts'
import { refusalText } from './record-google-swap-kit.ts'

const GMAIL = { id: 'gmail', name: 'Gmail' }

function b64url(text: string) {
  return Buffer.from(text).toString('base64url')
}

function file(name: string, body: unknown, status = 200, path = '/gmail/v1/users/me/messages') {
  return { case: name, method: 'GET', path, query: {}, status, body, recordedAt: '2026-12-12' }
}

function swap(body: unknown): unknown {
  return swappedGmailSession([file('x', body)], GMAIL)[0]?.body
}

function leaked(body: unknown) {
  const opened = openedViews(JSON.stringify(body)).join('\n').toLowerCase()
  return ['zuleica', 'bragantino'].filter((one) => opened.includes(one))
}

const Payload = z.object({
  filename: z.string(),
  parts: z.array(z.object({ filename: z.string() })),
})

test('a body that says "charset" does not stop the swap, and the kept Content-Type still has it', () => {
  const html = b64url('<meta charset="utf-8"> Zuleica Bragantino')
  const out = swappedGmailSession(
    [
      file('x', {
        payload: {
          headers: [{ name: 'Content-Type', value: 'text/html; charset="utf-8"' }],
          body: { data: html },
        },
      }),
    ],
    GMAIL,
  )[0]?.body
  assert.ok(JSON.stringify(out).includes('charset='))
  assert.deepEqual(leaked(out), [])
})

test('a refusal with Google quota wording passes the vocabulary; a name does not', () => {
  const body = {
    error: {
      code: 403,
      message: 'Quota exceeded for metric total cost units per minute caribou proto messages',
    },
  }
  assert.doesNotThrow(() => assertKnownRefusal(refusalText(body)))
  const named = { error: { code: 403, message: 'Quota exceeded Zuleica' } }
  assert.throws(() => assertKnownRefusal(refusalText(named)))
})

test('a part with no file name keeps none, and an attachment name is invented', () => {
  const out = swap({
    payload: {
      filename: '',
      parts: [
        { partId: '1', filename: 'Boleto Zuleica.pdf', body: { attachmentId: 'x1', size: 9 } },
      ],
    },
  })
  const { payload } = z.object({ payload: Payload }).parse(out)
  assert.equal(payload.filename, '')
  assert.match(payload.parts[0]?.filename ?? '', /^arquivo\d+\.pdf$/)
})
