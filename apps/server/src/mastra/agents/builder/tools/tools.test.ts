import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { RequestContext } from '@mastra/core/request-context'
import { createTool } from '@mastra/core/tools'
import { z } from 'zod'
import { builderTools } from './index.ts'

async function sendTestApp() {
  return 'https://x-teste.example.test/'
}

async function labelOf() {
  return undefined
}

function fakeTool(id: string) {
  return createTool({ id, description: id, inputSchema: z.object({}), execute: async () => ({}) })
}

describe('builderTools', () => {
  test('adds the host tools given as an object', async () => {
    const lookup = fakeTool('lookup')

    const tools = await builderTools(
      { lookup },
      sendTestApp,
      labelOf,
    )({ requestContext: new RequestContext() })

    assert.equal(tools.lookup, lookup)
    assert.notEqual(tools.publish, undefined)
    assert.equal(tools.preview_url, undefined)
  })

  test('resolves host tools given as a function with the request context', async () => {
    const requestContext = new RequestContext()
    requestContext.set('company', 'acme')
    const seen: unknown[] = []

    const tools = await builderTools(
      ({ requestContext: received }) => {
        seen.push(received.get('company'))
        return { lookup: fakeTool('lookup') }
      },
      sendTestApp,
      labelOf,
    )({ requestContext })

    assert.deepEqual(seen, ['acme'])
    assert.ok(Object.keys(tools).includes('lookup'))
  })

  test('works without host tools', async () => {
    const tools = await builderTools(
      undefined,
      sendTestApp,
      labelOf,
    )({ requestContext: new RequestContext() })

    assert.ok(Object.keys(tools).includes('submit_plan'))
  })

  test('refuses a host tool that would replace one of the Builder tools', async () => {
    for (const name of ['submit_plan', 'publish']) {
      await assert.rejects(
        builderTools(
          { [name]: fakeTool(name) },
          sendTestApp,
          labelOf,
        )({
          requestContext: new RequestContext(),
        }),
        new RegExp(name),
      )
    }
  })
})
