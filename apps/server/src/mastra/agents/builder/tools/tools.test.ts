import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { RequestContext } from '@mastra/core/request-context'
import { createTool } from '@mastra/core/tools'
import { z } from 'zod'
import { builderTools } from './index.ts'

function fakeTool(id: string) {
  return createTool({ id, description: id, inputSchema: z.object({}), execute: async () => ({}) })
}

describe('builderTools', () => {
  test('adds the host tools given as an object', async () => {
    const publish = fakeTool('publish')

    const tools = await builderTools({ publish })({ requestContext: new RequestContext() })

    assert.equal(tools.publish, publish)
    assert.notEqual(tools.preview_url, undefined)
  })

  test('resolves host tools given as a function with the request context', async () => {
    const requestContext = new RequestContext()
    requestContext.set('company', 'acme')
    const seen: unknown[] = []

    const tools = await builderTools(({ requestContext: received }) => {
      seen.push(received.get('company'))
      return { publish: fakeTool('publish') }
    })({ requestContext })

    assert.deepEqual(seen, ['acme'])
    assert.ok(Object.keys(tools).includes('publish'))
  })

  test('works without host tools', async () => {
    const tools = await builderTools(undefined)({ requestContext: new RequestContext() })

    assert.ok(Object.keys(tools).includes('submit_plan'))
  })

  test('refuses a host tool that would replace one of the Builder tools', async () => {
    await assert.rejects(
      builderTools({ submit_plan: fakeTool('submit_plan') })({
        requestContext: new RequestContext(),
      }),
      /submit_plan/,
    )
  })
})
