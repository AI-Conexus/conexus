import { CompanyRecord } from '@conexus/contracts'

const COMPANY_ID = 'b'.repeat(32)

/** A company of the Central awaiting its administrator, its owner invitation in `state`. */
export function awaitingCompany(
  state: 'PENDING' | 'EXPIRED' | 'DECLINED' | 'CANCELED' = 'PENDING',
) {
  return CompanyRecord.parse({
    companyId: COMPANY_ID,
    cnpj: '12ABC34501DE35',
    legalName: 'Empresa Teste Ltda',
    name: 'Empresa Teste',
    registeredAt: '2026-10-16T12:00:00.000Z',
    revision: 0,
    state: {
      kind: 'AWAITING_OWNER',
      ownerInvitation: {
        id: 'c'.repeat(32),
        email: 'davi@example.test',
        state,
        expiresAt: '2026-10-18T12:00:00.000Z',
        revision: 0,
      },
    },
  })
}

export const ACTIVE_COMPANY = CompanyRecord.parse({
  ...awaitingCompany(),
  state: {
    kind: 'ACTIVE',
    activeSince: '2026-10-17T12:00:00.000Z',
    owners: [{ name: 'Davi Costa', email: 'davi@example.test' }],
  },
})

/** A company the Central started to delete, its database still in Neon. */
export const DELETING_COMPANY = CompanyRecord.parse({
  ...awaitingCompany(),
  state: { kind: 'DELETING' },
})
