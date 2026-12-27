import { mediaTypeOf } from '@conexus/app-contract'
import type { HostLabel, TestApp } from '@conexus/contracts'
import { testAppOf } from '@conexus/contracts'
import { RequestContext } from '@mastra/core/request-context'
import { createTool } from '@mastra/core/tools'
import type { WorkspaceFilesystem, WorkspaceSandbox } from '@mastra/core/workspace'
import { z } from 'zod'
import { APP_DIR } from '../modes/build.ts'
import { appIdFrom } from '../sandboxes.ts'

/** A built file by its path under `dist/`. */
export type TestAppFile = Readonly<{ path: string; bytes: Uint8Array; mediaType: string }>

/** The host's door to the platform: puts the files on the app's test host and answers its link. */
export type SendTestApp = (app: TestApp, files: readonly TestAppFile[]) => Promise<string>

/** The address label the Hub stored for the Projeto an app id names, none when it names no live Projeto with an address. */
// biome-ignore lint/plugin: the app id is the host's opaque key into its machines (C23)
export type TestAppLabelOf = (appId: string) => Promise<HostLabel | undefined>

const BUILD_TIMEOUT_MS = 5 * 60 * 1000
const ERROR_CHARS = 4000

export function publishTool(send: SendTestApp, labelOf: TestAppLabelOf, appDir: string = APP_DIR) {
  return createTool({
    id: 'publish',
    description:
      'Build the app (npm run build in the app folder) and publish dist/ to its public test link. Returns the link, or the build error to fix.',
    inputSchema: z.object({}),
    outputSchema: z.object({ url: z.string() }),
    execute: async (_input, context) => {
      const requestContext = context.requestContext ?? new RequestContext()
      const label = await labelOf(appIdFrom(requestContext))
      const app = label === undefined ? undefined : testAppOf(label)
      if (!app)
        throw new Error('This app is no live Projeto with an address, so it has no test link.')
      const sandbox = await context.workspace?.resolveSandbox({ requestContext })
      const filesystem = await context.workspace?.resolveFilesystem({ requestContext })
      if (!sandbox || !filesystem) throw new Error('This app has no machine.')
      await build(sandbox, appDir)
      const files = await distOf(filesystem, appDir)
      if (files.length === 0) throw new Error('The build left no files in dist/.')
      return { url: await send(app, files) }
    },
  })
}

async function build(sandbox: WorkspaceSandbox, appDir: string): Promise<void> {
  const built = await sandbox.executeCommand?.('npm', ['run', 'build'], {
    cwd: appDir,
    timeout: BUILD_TIMEOUT_MS,
  })
  if (!built) throw new Error('This app has no terminal.')
  if (built.exitCode !== 0) {
    throw new Error(`The build failed:\n${(built.stderr || built.stdout).slice(-ERROR_CHARS)}`)
  }
}

async function distOf(filesystem: WorkspaceFilesystem, appDir: string): Promise<TestAppFile[]> {
  const files: TestAppFile[] = []
  for (const { name, type } of await filesystem.readdir(`${appDir}/dist`, { recursive: true })) {
    if (type !== 'file') continue
    const bytes = await filesystem.readFile(`${appDir}/dist/${name}`)
    files.push({
      path: name,
      bytes: typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes,
      mediaType: mediaTypeOf(name),
    })
  }
  return files
}
