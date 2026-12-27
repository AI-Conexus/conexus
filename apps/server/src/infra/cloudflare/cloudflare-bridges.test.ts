import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { ConnectionId } from '@conexus/contracts'
import { fakeBridges } from './test-cloudflare-bridges.ts'

const TARGET = { host: '10.0.0.5', port: 5432 }

test('todo recurso que a ponte cria leva o prefixo ponte-', async (t) => {
  const cloudflare = await fakeBridges(t)
  const made = await cloudflare.bridges.create(ConnectionId.parse(randomUUID()), TARGET)
  assert.equal(made.kind, 'DONE')
  const names = cloudflare.held().map((each) => each.name)
  assert.equal(names.length, 5)
  for (const name of names) assert.ok(name.startsWith('ponte-'), name)
})

test('um id que não é da ponte não apaga nada, seja qual for o recurso', async (t) => {
  const cloudflare = await fakeBridges(t)
  const ours = ConnectionId.parse(randomUUID())
  const [mine, other] = [
    await cloudflare.bridges.create(ours, TARGET),
    await cloudflare.bridges.create(ConnectionId.parse(randomUUID()), TARGET),
  ]
  assert.ok(mine.kind === 'DONE' && other.kind === 'DONE')
  const ids = [
    'tunnelId',
    'dnsRecordId',
    'accessAppId',
    'accessPolicyId',
    'serviceTokenId',
  ] as const
  for (const id of ids) {
    const corrupted = { ...mine.value.record, [id]: other.value.record[id] }
    const removed = await cloudflare.bridges.remove(corrupted)
    assert.equal(removed.kind, 'MISMATCH', id)
  }
  assert.deepEqual(
    cloudflare.calls.filter((each) => each.method === 'DELETE'),
    [],
  )
})
