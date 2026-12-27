import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cappedBytes, cappedText } from './capped-text.ts'

const CAP = 1024

function inHalves(bytes: number): ReadableStream<Uint8Array> {
  const half = new Uint8Array(bytes / 2)
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(half)
      controller.enqueue(half)
      controller.close()
    },
  })
}

test('um corpo exatamente no teto é lido inteiro', async () => {
  assert.equal((await cappedBytes(inHalves(CAP), CAP))?.byteLength, CAP)
  assert.equal((await cappedText(inHalves(CAP), CAP))?.length, CAP)
})

test('um corpo acima do teto é nulo, e o texto é indefinido', async () => {
  assert.equal(await cappedBytes(inHalves(CAP + 2), CAP), null)
  assert.equal(await cappedText(inHalves(CAP + 2), CAP), undefined)
})

test('sem corpo, a leitura é vazia', async () => {
  assert.equal((await cappedBytes(null, CAP))?.byteLength, 0)
  assert.equal(await cappedText(null, CAP), '')
})
