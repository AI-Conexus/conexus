import type { CompanyId, ModelAccountId, PersonId, SignInId } from '@conexus/contracts'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import type { SealKeys } from '../../../infra/crypto/seal.ts'
import { open } from '../../../infra/crypto/seal.ts'
import type { ReadTx } from '../../../infra/database/database.ts'
import { Failure } from '../../../infra/failure.ts'

export function sealContext(row: {
  id: ModelAccountId | SignInId
  companyId: CompanyId
  personId: PersonId | null
  kind: string
  provider: string
}) {
  return {
    purpose: 'model-account',
    rowId: row.id,
    companyId: row.companyId,
    personId: row.personId,
    kind: row.kind,
    provider: row.provider,
  } as const
}

const Sealed = z.object({ sealed: z.instanceof(Buffer), key_id: z.string().min(1) })

/**
 * An account's sealed credential, through the one function that hands it out (Grant A); an
 * account removed meanwhile is not found.
 */
export async function sealedOf(tx: ReadTx, id: ModelAccountId | SignInId) {
  const result = await tx.execute(sql`select sealed, key_id from builder.sealed_of(${id})`)
  if (result.rows[0] === undefined) throw new Failure('NOT_FOUND')
  const found = Sealed.parse(result.rows[0])
  return { keyId: found.key_id, blob: found.sealed }
}

/** The credential sealed in an account, opened under its seal context. */
export async function credentialOf(
  deps: { sealKeys: SealKeys },
  tx: ReadTx,
  row: Parameters<typeof sealContext>[0],
) {
  return open(deps.sealKeys, sealContext(row), await sealedOf(tx, row.id))
}
