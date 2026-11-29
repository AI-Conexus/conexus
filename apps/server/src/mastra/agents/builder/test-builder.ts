import { after, before } from 'node:test'
import { Mastra } from '@mastra/core/mastra'
import { MASTRA_RESOURCE_ID_KEY, RequestContext } from '@mastra/core/request-context'
import { InMemoryStore } from '@mastra/core/storage'
import { createMockModel } from '@mastra/core/test-utils/llm-mock'
import { createTool } from '@mastra/core/tools'
import { z } from 'zod'
import { BUILDER_ID, createBuilder } from './controller.ts'
import type { LocalMachines } from './testing/local-machines.ts'
import { createLocalMachines } from './testing/local-machines.ts'
import type { HarnessModels } from './types.ts'
import { HARNESS_APP_ID_KEY } from './types.ts'

export let machines: LocalMachines
const stops: (() => Promise<void>)[] = []

before(async () => {
  machines = await createLocalMachines()
})

after(async () => {
  await Promise.all(stops.map((stop) => stop()))
  await machines.dispose()
})

export const hostTool = createTool({
  id: 'lookup',
  description: 'Test host tool',
  inputSchema: z.object({}),
  execute: async () => ({ ok: true }),
})

export async function sendTestApp() {
  return 'https://test-teste.example.test/'
}

export function modelsOf(given: HarnessModels = {}): Required<HarnessModels> {
  return {
    defaultFor: () => 'anthropic/claude-sonnet-5-5',
    resolve: (modelId) => modelId,
    memoryFor: () => ({
      observer: 'anthropic/claude-haiku-5-5',
      reflector: 'anthropic/claude-haiku-5-5',
    }),
    ...given,
  }
}

export function build(given: HarnessModels = {}) {
  const built = createBuilder({
    machine: machines.factory,
    models: modelsOf(given),
    tools: { lookup: hostTool },
    sendTestApp,
    testAppLabelOf: async () => undefined,
    plansDir: '.conexus/plans',
  })
  stops.push(built.stop)
  return built
}

export async function boot(given: HarnessModels = {}) {
  const built = build(given)
  new Mastra({
    agents: { [BUILDER_ID]: built.agent },
    agentControllers: { [BUILDER_ID]: built.controller },
    storage: new InMemoryStore(),
    // The test reporter refuses raw output; what a test needs from a log it reads from the result.
    logger: false,
  })
  await built.controller.init()
  return built
}

export function requestContextFor(appId: string): RequestContext {
  const requestContext = new RequestContext()
  requestContext.set(HARNESS_APP_ID_KEY, appId)
  return requestContext
}

export function requestContextInATurn(appId: string): RequestContext {
  const requestContext = requestContextFor(appId)
  requestContext.set(MASTRA_RESOURCE_ID_KEY, 'resource')
  requestContext.set('controller', {
    resourceId: 'resource',
    sessionId: 'session',
    session: { modelId: 'anthropic/claude-sonnet-5-5' },
  })
  return requestContext
}

export function mockModel(onStream: () => void) {
  const model = createMockModel({ mockText: 'ok', version: 'v2', spyStream: onStream })
  Object.defineProperty(model, 'provider', { value: 'anthropic' })
  return model
}

export async function until(done: () => boolean, ms = 10_000) {
  const limit = Date.now() + ms
  while (!done()) {
    if (Date.now() > limit) throw new Error('the condition did not come true in time')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}
