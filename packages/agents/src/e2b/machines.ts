import { E2BSandbox } from '@mastra/e2b'
import type { AppMachineFactory } from '../builder/types.ts'

/** How long E2B keeps a Project's machine alive between uses; `stop()` pauses it sooner. */
const MACHINE_LIFETIME_MS = 30 * 60 * 1000

/** The machine of each Project: one E2B sandbox named after the installation (`sandboxPrefix`) and the app, from the template `build-template.ts` builds. */
export function e2bMachines(deps: {
  apiKey: string
  template: string
  sandboxPrefix: string
}): AppMachineFactory {
  return ({ appId }) => {
    const sandbox = new E2BSandbox({
      id: `${deps.sandboxPrefix}-app-${appId}`,
      template: deps.template,
      apiKey: deps.apiKey,
      timeout: MACHINE_LIFETIME_MS,
    })
    return { sandbox, filesystem: sandbox.filesystem }
  }
}
