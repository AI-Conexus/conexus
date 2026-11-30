import type { Dataset } from '@conexus/app-contract'

/**
 * Declares once the lake tables the app reads (code C26), each by the name the app queries it by:
 * the check carries them to the manifest, which the Hub checks at each send and publish.
 */
export function defineData<const D extends Readonly<Record<string, Omit<Dataset, 'alias'>>>>(
  data: D,
): D {
  return data
}
