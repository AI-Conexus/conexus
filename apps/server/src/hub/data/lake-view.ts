import type { CatalogTable, CompanyId, PersonId, TeamId } from '@conexus/hub-api'
import type { LakeWhere, ReaderTags } from '../../platform/aws.ts'
import type { Principal } from '../access/public.ts'
import { roleAllows } from '../identity/public.ts'
import type { DataDeps } from './deps.ts'

/** A listed table with the name its SQL uses, which the contract carries only inside `table`. */
export type ListedTable = CatalogTable & Readonly<{ name: string }>

type LakeReading =
  | Readonly<{ kind: 'READY'; at: LakeWhere; tags: ReaderTags }>
  | Readonly<{ kind: 'NOT_READY' }>

/** What the person reads of the lake, and how: no lake, or one of a recipe the Hub does not read, is `NOT_READY`. */
export type LakeView = Readonly<{ tables: readonly ListedTable[]; reading: LakeReading }>

const NOTHING: LakeView = { tables: [], reading: { kind: 'NOT_READY' } }

/** Only the company's Assistant reads the lake until the agents' tool and the screen come (#1691, #1703). */
export function readsLake(principal: Principal): boolean {
  return principal.consumer === 'assistant' && principal.place.kind === 'COMPANY'
}

function atOf(date: Date | null): string | null {
  return date === null ? null : date.toISOString()
}

function tagsOf(
  who: Readonly<{ companyId: CompanyId; personId: PersonId }>,
  manager: boolean,
  teams: readonly TeamId[],
): ReaderTags {
  return { ...who, as: manager ? { kind: 'MANAGER' } : { kind: 'MEMBER', teams } }
}

/**
 * What the lake holds that the person reads, in one transaction of the Hub's database: the copied
 * tables of `current`, the treated ones of `tratado` and the models' of `negocio`, by the person's
 * grants (an owner or an administrator reads every table), and the session the person reads the
 * lake with.
 */
export async function lakeViewOf(
  deps: Pick<DataDeps, 'identity' | 'lake'>,
  principal: Principal,
): Promise<LakeView> {
  if (!readsLake(principal)) return NOTHING
  const { companyId, personId } = principal
  return deps.identity.readAs({ companyId, personId }, 'readCompany', async (tx, proof) => {
    const manager = roleAllows(proof.role, { connector: ['use'] })
    const reach = await deps.identity.mayReadLake(tx, { companyId, personId, role: proof.role })
    const copied = (await deps.lake.copied(tx)).filter(({ id }) => reach.copied(id))
    const built = (await deps.lake.built(tx, companyId)).filter((table) =>
      table.layer === 'tratado' ? reach.treated(table.copied) : reach.model(table.model),
    )
    const tables = [
      ...copied.map((table) => ({
        ...{ table: `current.${table.name}`, area: 'current' as const, name: table.name },
        ...{ label: table.label, columns: [...table.columns], copiedAt: atOf(table.copiedAt) },
      })),
      ...built.map((table) => ({
        ...{ table: `${table.layer}.${table.name}`, area: table.layer, name: table.name },
        ...{ label: table.label, columns: null, copiedAt: atOf(table.builtAt) },
      })),
    ].toSorted((a, b) => a.table.localeCompare(b.table))
    const lake = await deps.lake.lakeOf(tx, companyId)
    if (lake === null || !lake.ready || !deps.lake.readable.has(lake.template))
      return { tables, reading: { kind: 'NOT_READY' } }
    const teams = manager ? [] : await deps.identity.teamIdsOf(tx, companyId, personId)
    const at = { ...lake.where, lake: lake.lakeId }
    return {
      tables,
      reading: { kind: 'READY', at, tags: tagsOf({ companyId, personId }, manager, teams) },
    }
  })
}
