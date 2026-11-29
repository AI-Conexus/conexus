import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { testAppOfHost } from '@conexus/app-contract'
import { CompanyNickname, hostLabelOf } from '@conexus/hub-api'
import { RequestContext } from '@mastra/core/request-context'
import { LocalFilesystem, LocalSandbox, Workspace } from '@mastra/core/workspace'
import { HARNESS_APP_LABEL_KEY } from '../types.ts'
import type { SendTestApp, TestAppFile } from './publish.ts'
import { publishTool } from './publish.ts'

const APP_DIR = 'app'
const BUILD = `import { mkdirSync, writeFileSync } from 'node:fs'
mkdirSync('dist/assets', { recursive: true })
writeFileSync('dist/index.html', '<h1>oi</h1>')
writeFileSync('dist/assets/app.js', 'console.log(1)')`

let root: string
let workspace: Workspace

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'publish-'))
  await mkdir(join(root, APP_DIR), { recursive: true })
  await writeFile(join(root, APP_DIR, 'build.mjs'), BUILD)
  workspace = new Workspace({
    id: 'publish-test',
    filesystem: new LocalFilesystem({ id: 'fs', basePath: root }),
    sandbox: new LocalSandbox({ id: 'sb', workingDirectory: root }),
  })
})

after(() => rm(root, { recursive: true, force: true }))

async function publish(label: string, script: string, send: SendTestApp = async () => 'https://x') {
  await writeFile(
    join(root, APP_DIR, 'package.json'),
    JSON.stringify({ scripts: { build: script } }),
  )
  const requestContext = new RequestContext()
  requestContext.set(HARNESS_APP_LABEL_KEY, label)
  const execute = publishTool(send, APP_DIR).execute
  if (!execute) throw new Error('publish has no execute')
  return execute({}, { workspace, requestContext })
}

describe('publish', () => {
  test('builds the app and sends dist/ to the test host of the app', async () => {
    const sent: { worker: string; files: readonly TestAppFile[] }[] = []

    const answer = await publish('tarefas--acme', 'node build.mjs', async (app, files) => {
      sent.push({ worker: app.worker, files })
      return `https://${app.label}.conexusapp.tech/`
    })

    assert.deepEqual(answer, { url: 'https://tarefas--acme--teste.conexusapp.tech/' })
    assert.equal(sent[0]?.worker, 'teste-tarefas--acme')
    const byPath = Object.fromEntries((sent[0]?.files ?? []).map((file) => [file.path, file]))
    assert.deepEqual(Object.keys(byPath).sort(), ['assets/app.js', 'index.html'])
    assert.equal(byPath['index.html']?.mediaType, 'text/html')
    assert.equal(new TextDecoder().decode(byPath['assets/app.js']?.bytes), 'console.log(1)')
  })

  test('links a name with accents, spaces and a long length to a host the door serves', async () => {
    const nickname = CompanyNickname.parse('acme')
    const label = hostLabelOf({ name: `Controle de Estoque Ação ${'x'.repeat(80)}`, nickname })
    assert.ok(label)

    const links: string[] = []
    await publish(label, 'node build.mjs', async (app) => {
      const link = `https://${app.label}.conexusapp.tech/`
      links.push(link)
      return link
    })

    const host = new URL(links[0] ?? '').hostname
    const first = host.split('.')[0] ?? ''
    assert.match(first, /^controle-de-estoque-acao-x+--acme--teste$/)
    assert.ok(first.length <= 63)
    assert.equal(testAppOfHost(host, 'conexusapp.tech')?.worker, `teste-${label}`)
  })

  test('gives the build error back and sends nothing', async () => {
    let calls = 0
    await assert.rejects(
      publish(
        'tarefas--acme',
        'node -e "console.error(\'boom-no-build\'); process.exit(3)"',
        async () => {
          calls += 1
          return 'https://x'
        },
      ),
      /The build failed:[\s\S]*boom-no-build/,
    )
    assert.equal(calls, 0)
  })

  test('refuses an address that would name another Worker, before building', async () => {
    let calls = 0
    await assert.rejects(
      publish('x/../v-abc--acme', 'node build.mjs', async () => {
        calls += 1
        return 'https://x'
      }),
      /address cannot name a test app/,
    )
    assert.equal(calls, 0)
  })

  test('refuses a build that leaves no files', async () => {
    await rm(join(root, APP_DIR, 'dist'), { recursive: true, force: true })
    const emptyDist = `node -e "require('node:fs').mkdirSync('dist', { recursive: true })"`
    await assert.rejects(publish('tarefas--acme', emptyDist), /no files/)
  })
})
