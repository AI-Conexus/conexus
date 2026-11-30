import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { Mastra } from '@mastra/core/mastra'
import { InMemoryStore } from '@mastra/core/storage'
import { createMockModel } from '@mastra/core/test-utils/llm-mock'
import { submitPlanTool } from '@mastra/core/tools'
import { BUILDER_ID, createBuilder } from './controller.ts'
import { PLAN_MODE_AVAILABLE_TOOLS } from './modes/plan.ts'
import {
  boot,
  build,
  machines,
  mockModel,
  modelsOf,
  requestContextFor,
  requestContextInATurn,
  sendTestApp,
} from './test-builder.ts'
import { stoppable } from './testing/local-machines.ts'

describe('createBuilder', () => {
  test('gives the agent the controller tools, the web tools, publish and the host tools', async () => {
    const { agent } = build()

    const tools = await agent.listTools({ requestContext: requestContextInATurn('a') })

    assert.deepEqual(
      Object.keys(tools).sort(),
      [
        'ask_user',
        'submit_plan',
        'task_write',
        'task_update',
        'task_complete',
        'task_check',
        'web_search',
        'web_fetch',
        'publish',
        'lookup',
      ].sort(),
    )
  })

  test('keeps submit_plan on the agent, which is what the Studio plan card route looks for', async () => {
    const { agent } = build()

    const tools = await agent.listTools({ requestContext: requestContextInATurn('a') })

    assert.ok(Object.values(tools).some((tool) => 'id' in tool && tool.id === submitPlanTool.id))
  })

  test('registers the agent and the controller under the same id', () => {
    const { agent, controller } = build()

    assert.equal(agent.id, BUILDER_ID)
    assert.equal(controller.id, BUILDER_ID)
  })

  test('starts in build mode and plan transitions to build without the terminal tool', () => {
    const { controller } = build()

    const modes = controller.listModes()
    const plan = modes.find((mode) => mode.id === 'plan')

    assert.deepEqual(modes.map((mode) => mode.id).sort(), ['build', 'plan'])
    assert.equal(plan?.transitionsTo, 'build')
    assert.ok(!plan?.availableTools?.includes('mastra_workspace_execute_command'))
  })

  test('init runs once the host has built its Mastra, and runs twice without harm', async () => {
    const { controller } = await boot({ defaultFor: () => 'host/default' })

    await controller.init()

    const session = await controller.createSession({ requestContext: requestContextFor('a') })
    assert.equal(session.model.get(), 'host/default')
  })

  test('stop pauses the machines the conversations opened, and can run twice', async (t) => {
    const stopped: string[] = []
    const factory = machines.factory
    const { controller, stop } = createBuilder({
      sendTestApp,
      testAppLabelOf: async () => undefined,
      machine: (ctx) => {
        const machine = factory(ctx)
        t.mock.method(stoppable(machine.sandbox), 'stop', async () => {
          stopped.push(ctx.appId)
        })
        return machine
      },
      models: modelsOf({ resolve: () => mockModel(() => undefined) }),
    })
    new Mastra({ agentControllers: { [BUILDER_ID]: controller }, storage: new InMemoryStore() })
    await controller.init()
    const requestContext = requestContextFor('stop-app')
    const session = await controller.createSession({ requestContext })
    await session.sendMessage({ content: 'hello', requestContext })
    const created = machines.created.filter((appId) => appId === 'stop-app')
    assert.ok(created.length > 0)

    await stop()
    await stop()

    assert.deepEqual(stopped, ['stop-app'])
  })
})

describe('the Builder skills', () => {
  const BUILDER_SKILLS = ['conexus-app-build', 'conexus-app-plan', 'conexus-app-screens']

  async function skillsOfAnApp() {
    const { agent } = build()
    const skills = await agent.listSkills({ requestContext: requestContextInATurn('a') })
    return skills.map((skill) => skill.name).sort()
  }

  test('lists exactly the skills of @conexus/app-authoring, read from the server disk, none from the machine', async () => {
    const onTheMachine = join(machines.root, 'a', 'home/user/skills/from-the-machine')
    await mkdir(onTheMachine, { recursive: true })
    await writeFile(
      join(onTheMachine, 'SKILL.md'),
      '---\nname: from-the-machine\ndescription: Only the machine has it.\n---\n\nNo.\n',
    )

    assert.deepEqual(await skillsOfAnApp(), BUILDER_SKILLS)
  })

  test('cites in its instructions and modes only skills it has', async () => {
    const { agent, controller } = build()
    const own = await agent.getInstructions({ requestContext: requestContextInATurn('a') })
    const texts = [String(own), ...controller.listModes().map((mode) => String(mode.instructions))]
    const cited = new Set(texts.join('\n').match(/conexus-app-[a-z]+/g))

    assert.ok(cited.size > 0)
    const listed = await skillsOfAnApp()
    assert.deepEqual(
      [...cited].filter((name) => !listed.includes(name)),
      [],
    )
  })
})

describe('createBuilder in a controller session', () => {
  async function streamOptionsSeenByTheModel(modeId: string) {
    let streamOptions:
      | { tools?: { name: string }[]; providerOptions?: Record<string, unknown>; prompt?: unknown }
      | undefined
    const model = createMockModel({
      mockText: 'ok',
      version: 'v2',
      spyStream: (options) => {
        streamOptions = options
      },
    })
    Object.defineProperty(model, 'provider', { value: 'anthropic' })
    const { controller } = await boot({ defaultFor: () => 'test/model', resolve: () => model })
    const requestContext = requestContextFor('a')
    const session = await controller.createSession({ requestContext })
    await session.mode.switch({ modeId })

    await session.sendMessage({ content: 'hello', requestContext })

    return streamOptions
  }

  for (const modeId of ['plan', 'build']) {
    test(`puts the catalog of the three skills in the prompt in ${modeId} mode`, async () => {
      const options = await streamOptionsSeenByTheModel(modeId)
      const prompt = JSON.stringify(options?.prompt)

      // Only Mastra's catalog writes these elements; a bare name could come from the instructions.
      assert.ok(prompt.includes('<available_skills>'))
      for (const name of ['conexus-app-build', 'conexus-app-plan', 'conexus-app-screens'])
        assert.ok(prompt.includes(`<name>${name}</name>`), `missing ${name}`)
      assert.ok((options?.tools ?? []).some((tool) => tool.name === 'skill'))
    })
  }

  async function toolsSeenByTheModel(modeId: string): Promise<string[]> {
    return ((await streamOptionsSeenByTheModel(modeId))?.tools ?? []).map((tool) => tool.name)
  }

  for (const modeId of ['plan', 'build']) {
    test(`asks Anthropic to drop thinking blocks bound to another tools list in ${modeId} mode`, async () => {
      const options = await streamOptionsSeenByTheModel(modeId)

      assert.deepEqual(Object(options?.providerOptions).anthropic.thinking, {
        type: 'adaptive',
        blockBinding: { prefixMismatchBehavior: 'drop_block' },
      })
    })
  }

  test('shows the model each tool once in build mode, with the workspace, skill and host tools', async () => {
    const names = await toolsSeenByTheModel('build')

    assert.equal(new Set(names).size, names.length)
    for (const name of [
      'ask_user',
      'submit_plan',
      'task_write',
      'web_fetch',
      'publish',
      'lookup',
      'skill',
      'mastra_workspace_write_file',
      'mastra_workspace_execute_command',
    ]) {
      assert.ok(names.includes(name), `missing ${name}`)
    }
  })

  test('shows the model only the plan tools in plan mode, without the terminal', async () => {
    const names = await toolsSeenByTheModel('plan')

    assert.ok(names.includes('submit_plan'))
    assert.ok(names.includes('mastra_workspace_write_file'))
    assert.ok(!names.includes('mastra_workspace_execute_command'))
    assert.ok(!names.includes('publish'))
    assert.ok(names.every((name) => PLAN_MODE_AVAILABLE_TOOLS.includes(name)))
  })
})
