import type { LakeLayer, LakeTableName, TableRef } from '@conexus/hub-api'
import type { LakeContainer, ReaderAccess } from '../../platform/aws.ts'
import { policyOf } from '../../platform/aws.ts'
import type { LakeReach } from '../identity/public.ts'
import { holding } from '../identity/public.ts'

/** What one read of the lake asks: one table, or a person's SQL with the tables the Hub's reader named in it. */
export type LakeRead =
  | Readonly<{ kind: 'TABLE'; layer: LakeLayer; name: LakeTableName }>
  | Readonly<{ kind: 'QUERY'; named: readonly TableRef[] }>

/** How the read enters the reader, or the refusal of a query whose tables do not fit one policy. */
export type ReadAccess =
  | Readonly<{ kind: 'READER'; access: ReaderAccess }>
  | Readonly<{ kind: 'QUERY_REFUSED' }>

/**
 * The part of the reach this read needs: the table asked, or the container that covers each table
 * the SQL names. A table outside the reach is left out, so the narrowed policy never holds more
 * than the reach, and a name the reader missed only refuses.
 */
function narrowed(containers: readonly LakeContainer[], read: LakeRead): LakeContainer[] {
  switch (read.kind) {
    case 'TABLE':
      return holding(containers, read.layer, read.name).length === 0
        ? []
        : [{ kind: 'TABLE', layer: read.layer, name: read.name }]
    case 'QUERY':
      return read.named.flatMap(({ layer, table }) => holding(containers, layer, table))
    default:
      return read satisfies never
  }
}

/**
 * The reader's access for one read: the role alone for an owner or an administrator, the whole
 * reach's policy when it fits STS's limit, and otherwise only the part this read needs.
 */
export function readerAccessOf(reach: LakeReach, read: LakeRead): ReadAccess {
  if (reach.kind === 'ALL') return { kind: 'READER', access: { kind: 'ALL' } }
  const whole = policyOf(reach.containers)
  const policy = whole.kind === 'FITS' ? whole : policyOf(narrowed(reach.containers, read))
  return policy.kind === 'FITS'
    ? { kind: 'READER', access: { kind: 'POLICY', text: policy.text } }
    : { kind: 'QUERY_REFUSED' }
}
