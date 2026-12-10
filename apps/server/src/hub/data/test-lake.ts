import { fakeLakeReads } from '../../platform/test-lake-reads.ts'
import type { DataDeps } from './deps.ts'

/** A company with no lake, as the data's tests that look at nothing of it have it. */
export const NO_LAKE: DataDeps['lake'] = {
  lakeOf: async () => null,
  readable: new Set(),
  copied: async () => [],
  built: async () => [],
  reads: fakeLakeReads().reads,
  named: () => [],
  reconcile: () => undefined,
}
