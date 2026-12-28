import type { MastraClient } from '@mastra/client-js'
import { failureOfProblem, HubFailure } from './hub.ts'

/** The client `readLabMastra` hands to a read. */
export type LabMastra = MastraClient

/**
 * One read of the Lab's Mastra with Mastra's own client (web W9): same origin, the page's `fetch`,
 * answered or failed as a read of the Hub is. No retry of its own: TanStack Query owns that. The
 * client is loaded on the first read, so a page that never reads the Lab does not download it.
 */
export async function readLabMastra<T>(
  signal: AbortSignal,
  read: (client: LabMastra) => Promise<T>,
): Promise<T> {
  const library = await import('@mastra/client-js')
  const client = new library.MastraClient({
    baseUrl: globalThis.location.origin,
    apiPrefix: '/api/lab/mastra',
    retries: 0,
    abortSignal: signal,
    credentials: 'same-origin',
    fetch: (input, init) => globalThis.fetch(input, init),
  })
  try {
    return await read(client)
  } catch (error) {
    if (error instanceof library.MastraClientError) throw failureOfProblem(error.body)
    throw new HubFailure('HUB_UNREACHABLE', { cause: error })
  }
}
