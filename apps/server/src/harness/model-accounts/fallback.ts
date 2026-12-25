import type { CompanyId, ModelFallback } from '@conexus/hub-api'
import { ModelFallback as ModelFallbackSchema } from '@conexus/hub-api'
import { eq } from 'drizzle-orm'
import type { ReadTx } from '../../platform/database.ts'
import { companyModelFallback } from './tables.ts'

/** The company's automatic switch as saved: off with no models until someone sets it. */
export async function fallbackOf(tx: ReadTx, companyId: CompanyId): Promise<ModelFallback> {
  const [saved] = await tx
    .select({ enabled: companyModelFallback.enabled, chain: companyModelFallback.chain })
    .from(companyModelFallback)
    .where(eq(companyModelFallback.companyId, companyId))
  return ModelFallbackSchema.parse(saved ?? { enabled: false, chain: [] })
}
