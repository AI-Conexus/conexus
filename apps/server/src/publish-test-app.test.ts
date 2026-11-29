import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CloudflareAnswer, CloudflareApps, WorkerUpload } from './platform/cloudflare.ts'
import { testAppSender } from './publish-test-app.ts'

function cloudflareAnswering(answer: CloudflareAnswer<'UPLOADED' | 'NOT_STARTING'>) {
  const uploads: WorkerUpload[] = []
  const cloudflare: CloudflareApps = {
    async upload(input) {
      uploads.push(input)
      return answer
    },
    async remove() {
      throw new Error('publish never removes')
    },
    async exists() {
      throw new Error('publish never asks')
    },
  }
  return { cloudflare, uploads }
}

const APP = { worker: 'teste-tarefas', label: 'tarefas-teste' }
const FILES = [{ path: 'assets/app.js', bytes: new Uint8Array([1]), mediaType: 'text/javascript' }]

test('uploads the built files under assets/ as the Worker teste-<app> and answers the host link', async () => {
  const { cloudflare, uploads } = cloudflareAnswering({ kind: 'DONE', value: 'UPLOADED' })

  const url = await testAppSender(cloudflare, 'conexusapp.tech')(APP, FILES)

  assert.equal(url, 'https://tarefas-teste.conexusapp.tech/')
  assert.equal(uploads[0]?.worker, 'teste-tarefas')
  assert.deepEqual(
    uploads[0]?.files.map((file) => file.path),
    ['index.js', 'assets/assets/app.js'],
  )
  assert.equal(uploads[0]?.mainModule, 'index.js')
  assert.deepEqual(uploads[0]?.tags, ['teste'])
})

test('fails, with what Cloudflare said, when the app was not taken', async () => {
  for (const [answer, said] of [
    [{ kind: 'REFUSED' }, 'REFUSED'],
    [{ kind: 'NO_ANSWER' }, 'NO_ANSWER'],
    [{ kind: 'DONE', value: 'NOT_STARTING' }, 'NOT_STARTING'],
  ] as const) {
    const { cloudflare } = cloudflareAnswering(answer)

    await assert.rejects(testAppSender(cloudflare, 'conexusapp.tech')(APP, FILES), new RegExp(said))
  }
})
