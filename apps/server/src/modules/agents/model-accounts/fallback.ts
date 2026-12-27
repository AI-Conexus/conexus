import type { CompanyId, ModelFallback } from '@conexus/contracts'
import { ModelFallback as ModelFallbackSchema } from '@conexus/contracts'
import { eq } from 'drizzle-orm'
import type { ReadTx } from '../../../infra/database/database.ts'
import { companyModelFallback } from './schema.ts'

/** The company's automatic switch as saved: off with no models until someone sets it. */
export async function fallbackOf(tx: ReadTx, companyId: CompanyId): Promise<ModelFallback> {
  const [saved] = await tx
    .select({ enabled: companyModelFallback.enabled, chain: companyModelFallback.chain })
    .from(companyModelFallback)
    .where(eq(companyModelFallback.companyId, companyId))
  return ModelFallbackSchema.parse(saved ?? { enabled: false, chain: [] })
}
