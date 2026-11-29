import type { haveIBeenPwned } from 'better-auth/plugins'
import { createAuthClient } from 'better-auth/react'

const DEADLINE_MS = 10_000

/**
 * The library's own client, same origin and with cookies: the screens of sign-in, sign-out and the
 * password talk to the library's endpoints through it, never to a route of the Hub's own.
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
      $InferServerPlugin: {} as ReturnType<typeof haveIBeenPwned>,
    },
  ],
})
