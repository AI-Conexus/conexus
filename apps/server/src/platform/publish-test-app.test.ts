import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HostLabel, testAppOf } from '@conexus/contracts'
import { testAppSender } from './publish-test-app.ts'
import { fakeCloudflare } from './test-cloudflare.ts'

const LABEL = HostLabel.parse('tarefas--acme')
const APP = testAppOf(LABEL)
if (!APP) throw new Error('the label has no test app')
const FILES = [{ path: 'app.js', bytes: new Uint8Array([1]), mediaType: 'text/javascript' }]

test('uploads the built files under assets/ as the Worker teste-<app> and answers the host link', async () => {
  const { cloudflare, upload } = fakeCloudflare()

  const url = await testAppSender(cloudflare, 'conexusapp.tech')(APP, FILES)

  assert.equal(url, 'https://tarefas--acme--teste.conexusapp.tech/')
  const sent = upload('teste-tarefas--acme')
  assert.deepEqual(
    sent?.files.map((file) => file.path),
    ['index.js', 'assets/app.js'],
  )
  assert.equal(sent?.mainModule, 'index.js')
  assert.deepEqual(sent?.tags, ['teste'])
})

test('fails, with what Cloudflare said, when the app was not taken', async () => {
  for (const said of ['REFUSED', 'NO_ANSWER', 'NOT_STARTING'] as const) {
    const fake = fakeCloudflare()
    fake.script('upload', said)
    await assert.rejects(
      testAppSender(fake.cloudflare, 'conexusapp.tech')(APP, FILES),
      new RegExp(said),
    )
  }
})
