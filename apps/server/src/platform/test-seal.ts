import type { SealContext, SealKeys } from './seal.ts'
import { open } from './seal.ts'

export function testOpened(
  keys: SealKeys,
  context: SealContext,
  sealed: { keyId: string; blob: Uint8Array },
): string {
  return open(keys, context, sealed).reveal()
}
