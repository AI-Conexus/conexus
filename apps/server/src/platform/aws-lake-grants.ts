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
/** Whether the granter's own grant on a table took: `ABSENT` when the lake has no such table yet. */
type Sight = 'SEEN' | 'ABSENT' | 'FAILED'
/**
 * What a place's listing showed the granter. Recorded (#1647 G2): a table lists its grants only to a
 * granter holding its own grant there, and otherwise only its area's grants, at the end; a table the
 * lake lacks lists nothing at all. So only `WHOLE` holds every grant of the place.
 */
export type Listing =
  | Readonly<{ kind: 'WHOLE'; grants: readonly ListedGrant[] }>
  | Readonly<{ kind: 'HIDDEN' }>
  | Readonly<{ kind: 'ABSENT' }>
/** What a batch did: the entries that held, the ones that failed, and the distinct error codes of the failures. */
type BatchOutcome = Readonly<{ done: number; failed: number; codes: readonly string[] }>
/** What the granter saw of each table, with the distinct error codes of the ones it could not. */
export type Sighting = Readonly<{ sights: readonly Sight[]; codes: readonly string[] }>

/** The Lake Formation port of the lake's marks (card #1647): every call runs as the lake's granter. */
export type LakeGrants = Readonly<{
  /**
   * The granter grants itself `SELECT, DESCRIBE` with grant option on each table, which is what lets
   * it list the table's grants (U1, the founder's Q1 (d)); one answer per table, in order.
   */
  see(at: LakeWhere, tables: readonly TablePlace[]): Promise<Sighting>
  /** The place's conditional grants to the account's IAM principals, when the granter sees them all. */
  list(at: LakeWhere, place: LakePlace): Promise<AwsAnswer<Listing>>
  grant(at: LakeWhere, grants: readonly ConditionalGrant[]): Promise<BatchOutcome>
  revoke(at: LakeWhere, grants: readonly ListedGrant[]): Promise<BatchOutcome>
}>

const READ = ['SELECT', 'DESCRIBE'] as const
type ReadPermission = (typeof READ)[number]
type Entry = Omit<BatchPermissionsRequestEntry, 'Id'>
type PlacedEntry = Readonly<{ place: LakePlace; entry: Entry }>
// Each entry costs more the more grants its table holds (measured, #1647 G2): 20 marks onto a table
// of 60 took 8.4 s, and one grant of the granter's own 1.0 s at 40 and 1.8 s at 80. So a batch
// stays well inside the grants' request deadline (`GRANT_DEADLINES`, 15 s) on tables of 80 grants:
// 10 marks about 5 s, 4 own grants about 7 s. Four batches at a time (the study's M9).
const MARK_BATCH = 10
const SIGHT_BATCH = 4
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
): Entry {
  return {
    Principal: { DataLakePrincipalIdentifier: everyone(at) },
    Resource: resourceOf(at, grant.place),
    Permissions: [...permissions],
    Condition: { Expression: grant.expression },
  }
}

function selfEntry(at: LakeWhere, table: TablePlace): Entry {
  return {
    Principal: { DataLakePrincipalIdentifier: granterRoleArn(at.account, at.lake) },
    Resource: resourceOf(at, table),
    Permissions: [...READ],
    PermissionsWithGrantOption: [...READ],
  }
}

function placeKey(place: LakePlace): string {
  return place.kind === 'AREA' ? place.area : `${place.area}.${place.table}`
}

/**
 * The entries' positions in lanes of batches of `size`, one table's entries all in one lane: two
 * batches that write one table at once fail with `ConcurrentModificationException` (measured, #1647
 * G2: 4 and 6 of 20 at once on one table, none on two tables).
 */
function lanesOf(entries: readonly PlacedEntry[], size: number): number[][][] {
  const byPlace = new Map<string, number[]>()
  entries.forEach(({ place }, index) => {
    const key = placeKey(place)
    byPlace.set(key, [...(byPlace.get(key) ?? []), index])
  })
  const lanes: number[][][] = []
  let packing: number[] = []
  for (const group of byPlace.values()) {
    if (packing.length + group.length > size && packing.length > 0) {
      lanes.push([packing])
      packing = []
    }
    if (group.length <= size) packing.push(...group)
    else
      lanes.push(
        Array.from({ length: Math.ceil(group.length / size) }, (_, n) =>
          group.slice(n * size, (n + 1) * size),
        ),
      )
  }
  if (packing.length > 0) lanes.push([packing])
  return lanes
}

/** Each entry's failure code, in the entries' order: the lanes four at a time, each lane's batches in turn. */
async function inLanes(
  entries: readonly PlacedEntry[],
  size: number,
  send: (batch: readonly Entry[]) => Promise<readonly (string | undefined)[]>,
): Promise<(string | undefined)[]> {
  const lanes = lanesOf(entries, size)
  const codes: (string | undefined)[] = []
  let next = 0
  async function worker(): Promise<void> {
    for (let index = next++; index < lanes.length; index = next++) {
      for (const batch of lanes[index] ?? []) {
        const answered = await send(batch.flatMap((at) => entries[at]?.entry ?? []))
        batch.forEach((at, n) => {
          codes[at] = answered[n]
        })
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, lanes.length) }, worker))
  return codes
}

/** Each entry's failure code by its position in the batch; `undefined` for one that held. */
async function sent(
  attempt: Attempt,
  at: LakeWhere,
  kind: 'GRANT' | 'REVOKE',
  entries: readonly Entry[],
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
  entries: readonly PlacedEntry[],
): Promise<BatchOutcome> {
  const codes = await inLanes(entries, MARK_BATCH, (batch) => sent(attempt, at, kind, batch))
  const failed = codes.filter((code) => code !== undefined).length
  return { done: codes.length - failed, failed, codes: distinct(codes) }
}

const Listed = z.looseObject({
  Principal: z.looseObject({ DataLakePrincipalIdentifier: z.string() }),
  Resource: z.looseObject({
    Table: z.looseObject({ DatabaseName: z.string(), Name: z.string() }).nullish(),
    TableWithColumns: z.looseObject({ DatabaseName: z.string(), Name: z.string() }).nullish(),
  }),
  Condition: z.looseObject({ Expression: z.string() }).nullish(),
  Permissions: z.array(z.string()),
  PermissionsWithGrantOption: z.array(z.string()).nullish(),
})
type Listed = z.infer<typeof Listed>

/**
 * Whether a listed entry stands on the asked place. Recorded (#1647 U3): an ABAC grant lists as
 * `DESCRIBE` on `Table` and `SELECT` on `TableWithColumns`; an area's grant names its table
 * `ALL_TABLES`; and a table's listing ends with its area's grants.
 */
function isOn(place: LakePlace, entry: Listed): boolean {
  const listed = entry.Resource.Table ?? entry.Resource.TableWithColumns
  const name = place.kind === 'AREA' ? EVERY_TABLE : place.table
  return listed?.DatabaseName === place.area && listed.Name === name
}

/**
 * The place's conditional grant in one entry of its own, or null: only the account's principals
 * take a condition (recorded, #1647 U3: a role is refused one, "Condition not supported for the
 * given principal").
 */
function markOf(place: LakePlace, entry: Listed): ListedGrant | null {
  if (entry.Condition == null) return null
  const permissions = READ.filter((each) => entry.Permissions.includes(each))
  return { place, expression: entry.Condition.Expression, permissions }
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

/** Every entry of the place's listing, page after page; one cut short at its pages is refused. */
async function entriesOf(at: LakeWhere, place: LakePlace, { grants, abortSignal }: GrantSession) {
  const entries: unknown[] = []
  let next: string | undefined
  for (let page = 0; page < LIST_PAGES; page += 1) {
    const answer = await grants.send(
      new ListPermissionsCommand({ Resource: resourceOf(at, place), NextToken: next }),
      { abortSignal },
    )
    entries.push(...(answer.PrincipalResourcePermissions ?? []))
    next = answer.NextToken
    if (next === undefined) return entries
  }
  // A listing cut short may hide the very grants to revoke: the place is not seen.
  throw new RangeError('listing longer than its pages')
}

async function listed(at: LakeWhere, place: LakePlace, session: GrantSession): Promise<Listing> {
  const entries = await entriesOf(at, place, session)
  const granter = granterRoleArn(at.account, at.lake)
  const ours = entries.flatMap((entry) => {
    const parsed = Listed.safeParse(entry)
    return parsed.success && isOn(place, parsed.data) ? [parsed.data] : []
  })
  const own = new Set(
    ours
      .filter((entry) => entry.Principal.DataLakePrincipalIdentifier === granter)
      .flatMap((entry) => entry.PermissionsWithGrantOption ?? []),
  )
  if (!READ.every((each) => own.has(each))) {
    return entries.length === 0 ? { kind: 'ABSENT' } : { kind: 'HIDDEN' }
  }
  const found = ours.flatMap((entry) => markOf(place, entry) ?? [])
  return { kind: 'WHOLE', grants: merged(found) }
}

/** The adapter of the lake's marks in Lake Formation, over the one door of every AWS call (C56). */
export function lakeGrantsOf(attempt: Attempt): LakeGrants {
  return {
    async see(at, tables) {
      const entries = tables.map((table) => ({ place: table, entry: selfEntry(at, table) }))
      const codes = await inLanes(entries, SIGHT_BATCH, (batch) =>
        sent(attempt, at, 'GRANT', batch),
      )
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
        grants.map((grant) => ({ place: grant.place, entry: markEntry(at, grant, READ) })),
      ),
    revoke: (at, grants) =>
      counted(
        attempt,
        at,
        'REVOKE',
        grants.map((grant) => ({
          place: grant.place,
          entry: markEntry(at, grant, grant.permissions),
        })),
      ),
  }
}
