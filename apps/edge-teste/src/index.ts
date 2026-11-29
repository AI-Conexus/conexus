import { testAppOfHost } from '@conexus/app-contract'

/** Only a Worker `teste-<app>` is reachable here, so no production version or tool can be opened from this door. */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const app = testAppOfHost(new URL(request.url).hostname, env.APPS_DOMAIN)
    if (!app) return new Response('Not found', { status: 404 })
    try {
      return await env.DISPATCHER.get(app.worker).fetch(request)
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Worker not found')) {
        return new Response('Not found', { status: 404 })
      }
      throw error
    }
  },
} satisfies ExportedHandler<Env>
