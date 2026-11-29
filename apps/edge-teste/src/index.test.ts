import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import door from './index.ts'

const DOMAIN = 'conexusapp.tech'

function doorWith(workers: Record<string, (request: Request) => Response>) {
  const asked: string[] = []
  const env = {
    APPS_DOMAIN: DOMAIN,
    DISPATCHER: {
      get(name: string) {
        asked.push(name)
        const worker = workers[name]
        if (!worker) throw new Error(`Worker not found: ${name}`)
        return {
          async fetch(input: RequestInfo | URL, init?: RequestInit) {
            return worker(new Request(input, init))
          },
          connect(): Socket {
            throw new Error('the door never opens a socket')
          },
        }
      },
    },
  } satisfies Env
  return {
    asked,
    open: (url: string) => door.fetch(new Request(url), env),
  }
}

describe('the test door', () => {
  test('opens the Worker teste-<app> with the path and query untouched', async () => {
    const seen: string[] = []
    const { open } = doorWith({
      'teste-tarefas--acme': (request) => {
        seen.push(request.url)
        return new Response('app', { status: 200 })
      },
    })

    const response = await open('https://tarefas--acme--teste.conexusapp.tech/rotas/a?x=1')

    assert.equal(await response.text(), 'app')
    assert.deepEqual(seen, ['https://tarefas--acme--teste.conexusapp.tech/rotas/a?x=1'])
  })

  test('answers 404 for an app that was never published', async () => {
    const { open } = doorWith({})

    assert.equal((await open('https://nada--acme--teste.conexusapp.tech/')).status, 404)
  })

  test('never asks the namespace for what is not a test host', async () => {
    const { open, asked } = doorWith({ 'teste-tarefas--acme': () => new Response('app') })

    for (const url of [
      'https://tarefas.conexusapp.tech/',
      'https://x.tarefas--acme--teste.conexusapp.tech/',
      'https://--teste.conexusapp.tech/',
      'https://tarefas--acme-teste.other.tech/',
      'https://tarefas--acme-teste.conexusapp.tech/',
      'https://estoque--acme-teste.conexusapp.tech/',
      'https://tarefas--teste.conexusapp.tech/',
    ]) {
      assert.equal((await open(url)).status, 404, url)
    }
    assert.deepEqual(asked, [])
  })

  test('lets any other error out instead of hiding it as a missing app', async () => {
    const { open } = doorWith({
      'teste-tarefas--acme': () => {
        throw new Error('boom')
      },
    })

    await assert.rejects(open('https://tarefas--acme--teste.conexusapp.tech/'), /boom/)
  })
})
