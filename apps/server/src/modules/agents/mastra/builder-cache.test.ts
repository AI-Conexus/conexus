// biome-ignore-all lint/style/noProcessEnv: the Anthropic SDK reads its key from the environment, and each test puts the previous value back
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { describe, test } from 'node:test'
import { boot, requestContextFor } from '@conexus/agents/testing'
import { plantAnthropic } from '../../../testing/test-anthropic.ts'

describe('prompt cache of the builder', () => {
  const MODEL_ID = 'claude-sonnet-5-5'

  function withApiKey(t: TestContext) {
    const previous = process.env.ANTHROPIC_API_KEY
    process.env.ANTHROPIC_API_KEY = 'sk-ant-fake-local-proof'
    t.after(() => {
      if (previous === undefined) delete process.env.ANTHROPIC_API_KEY
      else process.env.ANTHROPIC_API_KEY = previous
    })
  }

  for (const modeId of ['build', 'plan']) {
    test(`asks Anthropic to cache the prompt for one hour in ${modeId} mode`, async (t) => {
      withApiKey(t)
      const anthropic = plantAnthropic(t, () => ({ kind: 'text', text: 'ok' }))
      const { controller } = await boot()
      const requestContext = requestContextFor('a')
      const session = await controller.createSession({ requestContext })
      await session.mode.switch({ modeId })

      await session.sendMessage({ content: 'hello', requestContext })

      const turn = anthropic.sent.filter((sent) => sent.model === MODEL_ID)
      assert.ok(turn.length > 0)
      for (const sent of turn)
        assert.deepEqual(Object(sent.body).cache_control, { type: 'ephemeral', ttl: '1h' })
    })
  }
})
