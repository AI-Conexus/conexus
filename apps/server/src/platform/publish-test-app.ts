import type { TestApp } from '@conexus/app-contract'
import { APP_CALL_LIMITS, APP_COMPATIBILITY_DATE, ASSETS_FOLDER } from '@conexus/app-contract'
import type { CloudflareApps, WorkerFile } from './cloudflare.ts'

const SERVES_ASSETS_ONLY = 'export default { fetch: () => new Response(null, { status: 404 }) }'

/**
 * The Builder's `publish`: the built files go to the apps' namespace as the Worker `teste-<app>`,
 * which serves them from its static assets, and the link is the test door's host for that app.
 */
export function testAppSender(cloudflare: CloudflareApps, appsDomain: string) {
  return async (app: TestApp, files: readonly WorkerFile[]): Promise<string> => {
    const main = {
      path: 'index.js',
      bytes: new TextEncoder().encode(SERVES_ASSETS_ONLY),
      mediaType: 'text/javascript',
    }
    const sent = await cloudflare.upload({
      worker: app.worker,
      mainModule: main.path,
      compatibilityDate: APP_COMPATIBILITY_DATE[1],
      files: [main, ...files.map((file) => ({ ...file, path: `${ASSETS_FOLDER}/${file.path}` }))],
      tags: ['teste'],
      cpuMs: APP_CALL_LIMITS.cpuMs,
    })
    if (sent.kind !== 'DONE' || sent.value !== 'UPLOADED') {
      throw new Error(
        `Cloudflare did not take the app (${sent.kind === 'DONE' ? sent.value : sent.kind}).`,
      )
    }
    return `https://${app.label}.${appsDomain}/`
  }
}
