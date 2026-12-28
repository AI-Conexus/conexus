import { MastraClient, MastraClientError } from '@mastra/client-js'
import { failureOfProblem, HubFailure } from './hub.ts'

/**
 * Mastra's own client on the Lab's mount (web W9): same origin, the page's `fetch`, and its failures
 * as the Hub's. No retry of its own: TanStack Query owns that.
 */
function lab(signal: AbortSignal) {
  return new MastraClient({
    baseUrl: globalThis.location.origin,
    apiPrefix: '/api/lab/mastra',
    retries: 0,
    abortSignal: signal,
    credentials: 'same-origin',
    fetch: (input, init) => globalThis.fetch(input, init),
  })
}

/** One read of the Lab's Mastra, answered or failed as a read of the Hub is. */
/** The client `readLabMastra` hands to a read. */
export type LabMastra = MastraClient

export async function readLabMastra<T>(
  signal: AbortSignal,
  read: (client: MastraClient) => Promise<T>,
): Promise<T> {
  try {
    return await read(lab(signal))
  } catch (error) {
    if (error instanceof MastraClientError) throw failureOfProblem(error.body)
    throw new HubFailure('HUB_UNREACHABLE', { cause: error })
  }
}
