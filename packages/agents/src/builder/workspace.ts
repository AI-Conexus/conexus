import { WORKSPACE_TOOLS, Workspace } from '@mastra/core/workspace'
import type { AppSandboxes } from './sandboxes.ts'
import { appIdFrom } from './sandboxes.ts'

export function createBuilderWorkspace(sandboxes: AppSandboxes): Workspace {
  return new Workspace({
    id: 'builder',
    filesystem: ({ requestContext }) => sandboxes.forApp(appIdFrom(requestContext)).filesystem,
    sandbox: ({ requestContext }) => sandboxes.forApp(appIdFrom(requestContext)).sandbox,
    sandboxCacheKey: ({ requestContext }) => appIdFrom(requestContext),
    tools: {
      [WORKSPACE_TOOLS.SANDBOX.EXECUTE_COMMAND]: { backgroundProcesses: { abortSignal: null } },
    },
  })
}
