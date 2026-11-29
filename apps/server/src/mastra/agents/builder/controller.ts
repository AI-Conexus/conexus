import type { Agent } from '@mastra/core/agent'
import { AgentController } from '@mastra/core/agent-controller'
import { createCodingAgent } from '@mastra/core/coding-agent'
import { createBuilderMemory } from './memory.ts'
import { BUILD_MODE_ID, createBuilderModes } from './modes/index.ts'
import { builderModel, memoryModels, seedConversationModels } from './model.ts'
import { instructions } from './prompt.ts'
import { AppSandboxes } from './sandboxes.ts'
import { CONTROLLER_BUILTIN_TOOL_IDS, builderTools } from './tools/index.ts'
import type { AppMachineFactory, HarnessModels, HarnessTools } from './types.ts'
import { createBuilderWorkspace } from './workspace.ts'

export const BUILDER_ID = 'builder'

const MAX_STEPS = 1_000

const DEFAULT_PLANS_DIR = '.conexus/plans'

export interface BuilderDeps {
  machine: AppMachineFactory
  models: Required<HarnessModels>
  tools?: HarnessTools
  plansDir?: string
}

/**
 * The Builder: its agent and its controller, registered by the host's one `new Mastra`. The host
 * calls `controller.init()` once that exists (Mastra's own routes call it too, and it is idempotent)
 * and `stop()` when it shuts down, which pauses the machines `Mastra.shutdown()` does not know.
 */
export function createBuilder(deps: BuilderDeps): {
  agent: Agent
  controller: AgentController
  stop: () => Promise<void>
} {
  const sandboxes = new AppSandboxes(deps.machine)
  const memory = createBuilderMemory(memoryModels(deps.models))
  const workspace = createBuilderWorkspace(sandboxes)
  const agent = createCodingAgent({
    id: BUILDER_ID,
    name: 'Builder',
    instructions,
    model: builderModel(deps.models),
    tools: builderTools(deps.tools),
    memory,
    workspace,
    defaultOptions: {
      maxSteps: MAX_STEPS,
      providerOptions: {
        anthropic: {
          cacheControl: { type: 'ephemeral', ttl: '1h' },
          thinking: { type: 'adaptive', blockBinding: { prefixMismatchBehavior: 'drop_block' } },
        },
      },
    },
  })
  const controller = new AgentController({
    id: BUILDER_ID,
    agent,
    modes: createBuilderModes({ plansDir: deps.plansDir ?? DEFAULT_PLANS_DIR }),
    defaultModeId: BUILD_MODE_ID,
    memory,
    workspace,
    initialState: { yolo: true },
    disableBuiltinTools: [...CONTROLLER_BUILTIN_TOOL_IDS],
  })
  seedConversationModels(controller, deps.models.defaultFor)
  return {
    agent,
    controller,
    async stop() {
      try {
        await sandboxes.stopAll()
      } finally {
        workspace.clearSandboxCache()
      }
    },
  }
}
