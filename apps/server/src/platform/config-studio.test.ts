import assert from 'node:assert/strict'
import { test } from 'node:test'
import { studioConfigOf } from './config-studio.ts'

const LOCAL = 'http://localhost:4000'
const ON = { HUB_STUDIO: '1', HUB_STUDIO_COMPANY: 'dev' } as const

test('estúdio: sem HUB_STUDIO não há estúdio, mesmo na origem local', () => {
  assert.equal(studioConfigOf({}, 'https://hub.example.test'), undefined)
  assert.equal(studioConfigOf({ HUB_STUDIO_COMPANY: 'dev' }, LOCAL), undefined)
})

test('estúdio: HUB_STUDIO na origem http://localhost liga o estúdio e nomeia a empresa', () => {
  assert.deepEqual(studioConfigOf(ON, LOCAL), { company: 'dev' })
})

test('estúdio: HUB_STUDIO é recusado fora de http://localhost e sem a empresa', () => {
  for (const origin of [
    'https://hub.example.test',
    'https://localhost:4000',
    'http://127.0.0.1:4000',
  ]) {
    assert.throws(() => studioConfigOf(ON, origin), { code: 'CONFIG_INVALID' })
  }
  assert.throws(() => studioConfigOf({ HUB_STUDIO: '1' }, LOCAL), { code: 'CONFIG_INVALID' })
})

test('estúdio: o Hub recusa MASTRA_DEV, com o estúdio ou sem ele', () => {
  assert.throws(() => studioConfigOf({ MASTRA_DEV: 'true' }, LOCAL), { code: 'CONFIG_INVALID' })
  assert.throws(() => studioConfigOf({ ...ON, MASTRA_DEV: 'true' }, LOCAL), {
    code: 'CONFIG_INVALID',
  })
  assert.equal(studioConfigOf({ MASTRA_DEV: 'false' }, LOCAL), undefined)
})
