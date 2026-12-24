import type { LakeLayer } from '@conexus/hub-api'
import { useMay } from './member.ts'

/**
 * Whether the person gets a link to a table of the layer. The Prata and Ouro table page still
 * answers only who reads the treatments, so no one else is sent to it; delete with #2271.
 */
export function useOpensTable(): (layer: LakeLayer) => boolean {
  const treats = useMay().proposeTreatment
  return (layer) => layer === 'bronze' || treats
}
