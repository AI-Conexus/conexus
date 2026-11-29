import { mediaTypeOf, type TestApp, testAppOf } from '@conexus/app-contract'
import { RequestContext } from '@mastra/core/request-context'
import { createTool } from '@mastra/core/tools'
import { z } from 'zod'
import { APP_DIR } from '../modes/build.ts'
import { appIdFrom } from '../sandboxes.ts'

/** A built file by its path under `dist/`. */
export type TestAppFile = Readonly<{ path: string; bytes: Uint8Array; mediaType: string }>

/** The host's door to the platform: puts the files on the app's test host and answers its link. */
export type SendTestApp = (app: TestApp, files: readonly TestAppFile[]) => Promise<string>

const BUILD_TIMEOUT_MS = 5 * 60 * 1000
const ERROR_CHARS = 4000

export function publishTool(send: SendTestApp, appDir: string = APP_DIR) {
  return createTool({
    id: 'publish',
    description:
      'Build the app (npm run build in the app folder) and publish dist/ to its public test link. Returns the link, or the build error to fix.',
    inputSchema: z.object({}),
    outputSchema: z.object({ url: z.string() }),
    execute: async (_input, context) => {
      const requestContext = context.requestContext ?? new RequestContext()
      const app = testAppOf(appIdFrom(requestContext))
      if (!app) throw new Error('This app id cannot name a test app.')
      const sandbox = await context.workspace?.resolveSandbox({ requestContext })
      const filesystem = await context.workspace?.resolveFilesystem({ requestContext })
      if (!sandbox?.executeCommand || !filesystem) throw new Error('This app has no machine.')
      const build = await sandbox.executeCommand('npm', ['run', 'build'], {
        cwd: appDir,
        timeout: BUILD_TIMEOUT_MS,
      })
      if (build.exitCode !== 0) {
        throw new Error(`The build failed:\n${(build.stderr || build.stdout).slice(-ERROR_CHARS)}`)
      }
      const entries = await filesystem.readdir(`${appDir}/dist`, { recursive: true })
      const files: TestAppFile[] = []
      for (const { name, type } of entries) {
        if (type !== 'file') continue
        const bytes = await filesystem.readFile(`${appDir}/dist/${name}`)
        files.push({
          path: name,
          bytes: typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes,
          mediaType: mediaTypeOf(name),
        })
      }
      if (files.length === 0) throw new Error('The build left no files in dist/.')
      return { url: await send(app, files) }
    },
  })
}
