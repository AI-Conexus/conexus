import type { MastraAuthBetterAuth } from '@mastra/auth-better-auth'
import type { Mastra } from '@mastra/core/mastra'
import { MastraServer } from '@mastra/fastify'
import type { FastifyInstance } from 'fastify'
import { STUDIO_ORIGIN } from '../../../infra/config/studio.ts'
import type { Identity } from '../../../platform/identity/index.ts'

/**
 * The Studio's login: the Hub's own Better Auth, so the cookie of the Hub is the Studio's. Sign-up
 * stays off (the default would show "Sign up" and create people in the Hub's auth), and the owner of
 * every thread is the person of the session in the company of development, whatever `resource` the
 * client sends (Mastra's routes let it choose).
 */
export async function studioAuth(
  auth: Identity['auth'],
  company: string,
): Promise<MastraAuthBetterAuth> {
  // Loaded only when the Studio is on: the library drags in libsql's native binary, which the
  // image (installed `--omit=dev --omit=optional`) does not carry.
  const { MastraAuthBetterAuth } = await import('@mastra/auth-better-auth')
  return new MastraAuthBetterAuth({
    // @ts-expect-error: better-auth 1.7.28 types `Auth` invariantly in its options, so no configured instance matches the provider's parameter; the provider reads only `api.getSession` (`@mastra/auth-better-auth` 1.1.13).
    auth,
    signUpEnabled: false,
    mapUserToResourceId: ({ user }) => `company:${company}:person:${user.id}`,
  })
}

/**
 * Mastra's routes, in a scope beside the Hub's (card u6-construcao, decision B): the Hub's access
 * hook lives in its own `api` scope, so these routes carry Mastra's auth instead. The adapter does
 * not read `server.cors`, so the Studio's origin is given here; `@fastify/cors` is a development
 * dependency, loaded only when the Studio is on.
 */
export async function mountStudio(
  app: FastifyInstance,
  deps: { mastra: Mastra; auth: Identity['auth']; company: string },
): Promise<void> {
  const { default: cors } = await import('@fastify/cors')
  deps.mastra.setServer({
    ...deps.mastra.getServer(),
    auth: await studioAuth(deps.auth, deps.company),
  })
  await app.register(async (studio) => {
    await studio.register(cors, {
      origin: STUDIO_ORIGIN,
      credentials: true,
      allowedHeaders: ['content-type', 'authorization', 'x-mastra-client-type'],
    })
    await new MastraServer({ app: studio, mastra: deps.mastra }).init()
  })
}
