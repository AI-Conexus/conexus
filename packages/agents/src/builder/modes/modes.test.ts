import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { WORKSPACE_TOOLS } from '@mastra/core/workspace'
import { build as buildBuilder, requestContextInATurn } from '../test-builder.ts'
import { APP_DIR } from './build.ts'
import { BUILD_MODE_ID, createBuilderModes, PLAN_MODE_ID } from './index.ts'
import { PLAN_MODE_AVAILABLE_TOOLS } from './plan.ts'

const modes = createBuilderModes({ plansDir: '.conexus/plans' })
const plan = modes.find((mode) => mode.id === PLAN_MODE_ID)
const build = modes.find((mode) => mode.id === BUILD_MODE_ID)

describe('builder modes', () => {
  test('has a plan mode and a build mode, and build is the default', () => {
    assert.deepEqual(modes.map((mode) => mode.id).sort(), ['build', 'plan'])
    assert.equal(Object(build?.metadata).default, true)
    assert.equal(Object(plan?.metadata).default, false)
  })

  test('transitions from plan to build on approval', () => {
    assert.equal(plan?.transitionsTo, BUILD_MODE_ID)
  })

  test('gives the plan mode no way to run commands or delete files', () => {
    assert.deepEqual(plan?.availableTools, PLAN_MODE_AVAILABLE_TOOLS)
    assert.ok(!PLAN_MODE_AVAILABLE_TOOLS.includes(WORKSPACE_TOOLS.SANDBOX.EXECUTE_COMMAND))
    assert.ok(!PLAN_MODE_AVAILABLE_TOOLS.includes(WORKSPACE_TOOLS.FILESYSTEM.DELETE))
    assert.ok(PLAN_MODE_AVAILABLE_TOOLS.includes('submit_plan'))
  })

  test('leaves the build mode unrestricted', () => {
    assert.equal(build?.availableTools, undefined)
  })

  test('tells the model to write the plan in the plans directory it is given', () => {
    assert.ok(plan?.instructions?.includes('.conexus/plans/<slug>.md'))
    const custom = createBuilderModes({ plansDir: 'custom/plans' }).find(
      (mode) => mode.id === PLAN_MODE_ID,
    )
    assert.ok(custom?.instructions?.includes('custom/plans/<slug>.md'))
    assert.ok(!custom?.instructions?.includes('.conexus/plans'))
  })

  test('builds in the app directory', async () => {
    const { agent } = buildBuilder()

    const own = await agent.getInstructions({ requestContext: requestContextInATurn('a') })

    assert.ok(String(own).includes(APP_DIR))
  })

  test('leaves the model out of both modes so a new conversation starts on the host default', () => {
    assert.deepEqual(
      modes.map((mode) => mode.defaultModelId),
      [undefined, undefined],
    )
  })
})
