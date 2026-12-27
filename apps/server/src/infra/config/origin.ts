import { z } from 'zod'

/** The address of a Hub run on this machine: plain http, to `localhost` only. */
export function isLocalOrigin(origin: string): boolean {
  const url = URL.parse(origin)
  return url?.protocol === 'http:' && url.hostname === 'localhost'
}

/** The Hub's address as the browser sees it, the only `Origin` its writes accept (security S24): https, or plain http to `localhost` for a Hub run on this machine. */
export const PublicOrigin = z
  .string()
  .refine(
    (value) =>
      URL.parse(value)?.origin === value &&
      (isLocalOrigin(value) || URL.parse(value)?.protocol === 'https:'),
  )
  .brand('PublicOrigin')
export type PublicOrigin = z.infer<typeof PublicOrigin>
