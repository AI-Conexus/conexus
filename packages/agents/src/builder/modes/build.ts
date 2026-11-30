import type { AgentControllerMode } from '@mastra/core/agent-controller'

export const BUILD_MODE_ID = 'build'
export const APP_DIR = '/home/user/app'

export function createBuildMode(): AgentControllerMode {
  return {
    id: BUILD_MODE_ID,
    name: 'Build',
    description: 'Writes the app in the sandbox, runs it and proves it works.',
    instructions: `You are in BUILD mode. You can read, write and run commands in the sandbox.`,
    metadata: { default: true },
  }
}
