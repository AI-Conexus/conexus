import type { COMPANY_CODES, INVITATION_CODES, Role } from '@conexus/contracts'
import type { BetterAuthClientPlugin } from 'better-auth/client'
import { organizationClient } from 'better-auth/client/plugins'
import type { haveIBeenPwned } from 'better-auth/plugins'
import { createAuthClient } from 'better-auth/react'

const DEADLINE_MS = 10_000

type InvitationBody = { invitationId: string }
type InvitationPasswordBody = InvitationBody & { name: string; password: string }
type InvitationErrors = {
  [K in keyof typeof INVITATION_CODES]: { readonly code: K; message: string }
}

type CompanyErrors = {
  [K in keyof typeof COMPANY_CODES]: { readonly code: K; message: string }
}

/**
 * The names of the server's roles, from which the library types the role it takes. Only the type:
 * the table of what each role does is the server's, and no screen asks the client about it.
 */
// biome-ignore lint/nursery/noUnsafeTypeAssertion: types only; the client reads `roles` at runtime for `checkRolePermission`, which no screen calls
const ROLE_NAMES = {} as { roles: Record<Role, never> }

/**
 * The codes the Hub's hooks on the library's member endpoints add: they have no endpoint
 * of their own, so this only types what those endpoints can refuse with.
 */
const companyClient = {
  id: 'conexus-company',
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: the hooks have no client side; this only types their error codes
  $InferServerPlugin: {} as { id: 'conexus-company'; $ERROR_CODES: CompanyErrors },
} satisfies BetterAuthClientPlugin

/**
 * The Hub's invitation plugin (`/api/auth/invitation/*`): what an invitee with no account does with
 * the link, which the library's own endpoints refuse without a session. Its codes are typed from
 * the contract the server defines them with.
 */
const invitationClient = {
  id: 'conexus-invitation',
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: the server plugin has no client side; this only types its error codes
  $InferServerPlugin: {} as { id: 'conexus-invitation'; $ERROR_CODES: InvitationErrors },
  getActions: ($fetch) => ({
    invitation: {
      password: (body: InvitationPasswordBody) =>
        $fetch<null>('/invitation/password', { method: 'POST', body }),
      decline: (body: InvitationBody) =>
        $fetch<null>('/invitation/decline', { method: 'POST', body }),
    },
  }),
} satisfies BetterAuthClientPlugin

/**
 * The library's own client, same origin and with cookies: the screens of sign-in, sign-out, the
 * password and the company's invitations talk to the library's endpoints through it, never to a
 * route of the Hub's own.
 */
export const authClient = createAuthClient({
  baseURL: globalThis.location.origin,
  // The fetch is read at each call, so a page that replaces `fetch` later is still the one served.
  fetchOptions: {
    credentials: 'same-origin',
    timeout: DEADLINE_MS,
    customFetchImpl: (input, init) => globalThis.fetch(input, init),
  },
  plugins: [
    {
      id: 'have-i-been-pwned',
      // biome-ignore lint/nursery/noUnsafeTypeAssertion: the plugin has no client side; this only types the server plugin's error codes
      $InferServerPlugin: {} as ReturnType<typeof haveIBeenPwned>,
    },
    organizationClient({ ...ROLE_NAMES, teams: { enabled: true } }),
    invitationClient,
    companyClient,
  ],
})
