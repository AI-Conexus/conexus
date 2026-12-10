import type { BatchPermissionsRequestEntry, Resource } from '@aws-sdk/client-lakeformation'
import {
  BatchGrantPermissionsCommand,
  BatchRevokePermissionsCommand,
  ListPermissionsCommand,
} from '@aws-sdk/client-lakeformation'
import type { LakeTableName } from '@conexus/hub-api'
import { LAKE_LAYERS } from '@conexus/hub-api'
import { z } from 'zod'
import { granterRoleArn, lakeCatalogId } from './aws-names.ts'
import type { Attempt, AwsAnswer, GrantSession, LakeWhere } from './aws-session.ts'

/** The areas a reader reads, and so the only ones the granter holds the grant option on. */
export const GrantArea = z.enum(LAKE_LAYERS)
export type GrantArea = z.infer<typeof GrantArea>
/** Where a grant lands: one table of an area, or every table of it, present and future (`TableWildcard`). */
export type LakePlace =
  | Readonly<{ kind: 'AREA'; area: GrantArea }>
  | Readonly<{ kind: 'TABLE'; area: GrantArea; table: LakeTableName }>
export type TablePlace = Extract<LakePlace, { kind: 'TABLE' }>
/** A grant to every IAM principal of the account under a condition: how a mark reads in Lake Formation. */
export type ConditionalGrant = Readonly<{ place: LakePlace; expression: string }>
/** A conditional grant as Lake Formation lists it, with what it holds there. */
export type ListedGrant = ConditionalGrant & Readonly<{ permissions: readonly ReadPermission[] }>
/** Whether the granter sees a table's grants: `ABSENT` when the lake has no such table yet. */
type Sight = 'SEEN' | 'ABSENT' | 'FAILED'
/** What a batch did: the entries that held, the ones that failed, and the distinct error codes of the failures. */
type BatchOutcome = Readonly<{ done: number; failed: number; codes: readonly string[] }>
/** What the granter saw of each table, with the distinct error codes of the ones it could not. */
type Sighting = Readonly<{ sights: readonly Sight[]; codes: readonly string[] }>

/** The Lake Formation port of the lake's marks (card #1647): every call runs as the lake's granter. */
export type LakeGrants = Readonly<{
  /**
   * The granter grants itself `SELECT, DESCRIBE` with grant option on each table, which is what lets
   * it list the table's grants (U1, the founder's Q1 (d)); one answer per table, in order.
   */
  see(at: LakeWhere, tables: readonly TablePlace[]): Promise<Sighting>
  /** The place's conditional grants to the account's IAM principals; the rest of the listing is not the marks'. */
  list(at: LakeWhere, place: LakePlace): Promise<AwsAnswer<readonly ListedGrant[]>>
  grant(at: LakeWhere, grants: readonly ConditionalGrant[]): Promise<BatchOutcome>
  revoke(at: LakeWhere, grants: readonly ListedGrant[]): Promise<BatchOutcome>
}>

const READ = ['SELECT', 'DESCRIBE'] as const
type ReadPermission = (typeof READ)[number]
// Lake Formation's batches take 20 entries; four at a time (the study's M9).
const BATCH = 20
const AT_ONCE = 4
// A table lists in two pages, the second empty (U1); more than this is not a listing of marks.
const LIST_PAGES = 10
/**
 * Lake Formation's failure of one batch entry on a table the lake does not have (recorded, #1647
 * U3: "Insufficient Glue permissions to access table"). It answers so too in a lake whose areas the
 * granter holds no grant option on, which a granter entered from its own lake's session never is.
 */
const NO_SUCH_TABLE = 'AccessDeniedException'
/** How Lake Formation names the table of an area's grant (`TableWildcard`) in a listing. */
const EVERY_TABLE = 'ALL_TABLES'

function everyone(at: LakeWhere): string {
  return `${at.account}:IAMPrincipals`
}

function resourceOf(at: LakeWhere, place: LakePlace): Resource {
  const where = { CatalogId: lakeCatalogId(at.account, at.lake), DatabaseName: place.area }
  return place.kind === 'AREA'
    ? { Table: { ...where, TableWildcard: {} } }
    : { Table: { ...where, Name: place.table } }
}

function markEntry(
  at: LakeWhere,
  grant: ConditionalGrant,
  permissions: readonly ReadPermission[],
): Omit<BatchPermissionsRequestEntry, 'Id'> {
  return {
    Principal: { DataLakePrincipalIdentifier: everyone(at) },
    Resource: resourceOf(at, grant.place),
    Permissions: [...permissions],
    Condition: { Expression: grant.expression },
  }
}

function selfEntry(at: LakeWhere, table: TablePlace): Omit<BatchPermissionsRequestEntry, 'Id'> {
  return {
    Principal: { DataLakePrincipalIdentifier: granterRoleArn(at.account, at.lake) },
    Resource: resourceOf(at, table),
    Permissions: [...READ],
    PermissionsWithGrantOption: [...READ],
  }
}

/** Runs the batches of 20, four at a time, and keeps each batch's answer in order. */
async function inBatches<T, R>(
  items: readonly T[],
  each: (batch: readonly T[]) => Promise<R>,
): Promise<R[]> {
  const batches: T[][] = []
  for (let start = 0; start < items.length; start += BATCH)
    batches.push(items.slice(start, start + BATCH))
  const answers: R[] = []
  let next = 0
  async function worker(): Promise<void> {
    for (let index = next++; index < batches.length; index = next++) {
      const batch = batches[index]
      if (batch !== undefined) answers[index] = await each(batch)
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, batches.length) }, worker))
  return answers
}

/** Each entry's failure code by its position in the batch; `undefined` for one that held. */
async function sent(
  attempt: Attempt,
  at: LakeWhere,
  kind: 'GRANT' | 'REVOKE',
  entries: readonly Omit<BatchPermissionsRequestEntry, 'Id'>[],
): Promise<readonly (string | undefined)[]> {
  const Entries = entries.map((entry, index) => ({ ...entry, Id: String(index) }))
  async function work({ grants, abortSignal }: GrantSession) {
    const command =
      kind === 'GRANT'
        ? new BatchGrantPermissionsCommand({ Entries })
        : new BatchRevokePermissionsCommand({ Entries })
    const answer = await grants.send(command, { abortSignal })
    const failed = new Map(
      (answer.Failures ?? []).map((failure) => [
        failure.RequestEntry?.Id,
        failure.Error?.ErrorCode ?? 'unknown',
      ]),
    )
    return Entries.map((entry) => failed.get(entry.Id))
  }
  const call = kind === 'GRANT' ? 'BatchGrantPermissions' : 'BatchRevokePermissions'
  const answer = await attempt.grants(call, at, work)
  // A batch AWS refused or left unanswered failed whole; the next reconcile asks again.
  return answer.kind === 'DONE' ? answer.value : entries.map(() => answer.kind)
}

function distinct(codes: readonly (string | undefined)[]): string[] {
  return [...new Set(codes.filter((code) => code !== undefined))].sort()
}

async function counted(
  attempt: Attempt,
  at: LakeWhere,
  kind: 'GRANT' | 'REVOKE',
  entries: readonly Omit<BatchPermissionsRequestEntry, 'Id'>[],
): Promise<BatchOutcome> {
  const codes = (await inBatches(entries, (batch) => sent(attempt, at, kind, batch))).flat()
  const failed = codes.filter((code) => code !== undefined).length
  return { done: codes.length - failed, failed, codes: distinct(codes) }
}

const Listed = z.looseObject({
  Resource: z.looseObject({
    Table: z.looseObject({ DatabaseName: z.string(), Name: z.string() }).nullish(),
    TableWithColumns: z.looseObject({ DatabaseName: z.string(), Name: z.string() }).nullish(),
  }),
  Condition: z.looseObject({ Expression: z.string() }),
  Permissions: z.array(z.string()),
})

/**
 * The asked place's conditional grant in one listed entry, or null for any other: no condition,
 * another place. Recorded (#1647 U3): only the account's principals take a condition (a role is
 * refused one, "Condition not supported for the given principal"); an ABAC grant
 * lists as `DESCRIBE` on `Table` and `SELECT` on `TableWithColumns`; an area's grant names its
 * table `ALL_TABLES`; and a table's listing ends with its area's grants.
 */
function markOf(place: LakePlace, entry: unknown): ListedGrant | null {
  const parsed = Listed.safeParse(entry)
  if (!parsed.success) return null
  const listed = parsed.data.Resource.Table ?? parsed.data.Resource.TableWithColumns
  const name = place.kind === 'AREA' ? EVERY_TABLE : place.table
  if (listed?.DatabaseName !== place.area || listed.Name !== name) return null
  const permissions = READ.filter((each) => parsed.data.Permissions.includes(each))
  return { place, expression: parsed.data.Condition.Expression, permissions }
}

/** The listing's two entries of one grant made one, with the permissions of both. */
function merged(grants: readonly ListedGrant[]): ListedGrant[] {
  const byExpression = new Map<string, ListedGrant>()
  for (const grant of grants) {
    const known = byExpression.get(grant.expression)
    const permissions = READ.filter(
      (each) => grant.permissions.includes(each) || known?.permissions.includes(each) === true,
    )
    byExpression.set(grant.expression, { ...grant, permissions })
  }
  return [...byExpression.values()]
}

async function listed(at: LakeWhere, place: LakePlace, { grants, abortSignal }: GrantSession) {
  const found: ListedGrant[] = []
  let next: string | undefined
  for (let page = 0; page < LIST_PAGES; page += 1) {
    const answer = await grants.send(
      new ListPermissionsCommand({ Resource: resourceOf(at, place), NextToken: next }),
      { abortSignal },
    )
    for (const entry of answer.PrincipalResourcePermissions ?? []) {
      const mark = markOf(place, entry)
      if (mark !== null) found.push(mark)
    }
    next = answer.NextToken
    if (next === undefined) break
  }
  return merged(found)
}

/** The adapter of the lake's marks in Lake Formation, over the one door of every AWS call (C56). */
export function lakeGrantsOf(attempt: Attempt): LakeGrants {
  return {
    async see(at, tables) {
      const entries = tables.map((table) => selfEntry(at, table))
      const codes = (await inBatches(entries, (batch) => sent(attempt, at, 'GRANT', batch))).flat()
      const sights = codes.map((code) => {
        if (code === undefined) return 'SEEN'
        return code === NO_SUCH_TABLE ? 'ABSENT' : 'FAILED'
      })
      return { sights, codes: distinct(codes.filter((code) => code !== NO_SUCH_TABLE)) }
    },
    list: (at, place) =>
      attempt.grants('ListPermissions', at, (session) => listed(at, place, session)),
    grant: (at, grants) =>
      counted(
        attempt,
        at,
        'GRANT',
        grants.map((grant) => markEntry(at, grant, READ)),
      ),
    revoke: (at, grants) =>
      counted(
        attempt,
        at,
        'REVOKE',
        grants.map((grant) => markEntry(at, grant, grant.permissions)),
      ),
  }
}
