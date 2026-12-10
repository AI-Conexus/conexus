import type {
  CompanyId,
  GrantTo,
  LakeTableId,
  LakeTableName,
  TreatmentModelId,
} from '@conexus/hub-api'
import { LAKE_LAYERS } from '@conexus/hub-api'
import { and, eq, inArray } from 'drizzle-orm'
import type {
  ConditionalGrant,
  LakeGrants,
  LakeId,
  LakePlace,
  LakeWhere,
  ListedGrant,
  TablePlace,
  Where,
} from '../../platform/aws.ts'
import { TAG_COMPANY, TAG_GROUP_PREFIX, TAG_MANAGERS, TAG_READER } from '../../platform/aws.ts'
import type { Database, ReadTx } from '../../platform/database.ts'
import { databaseFailure } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { logFailure } from '../../platform/failure.ts'
import { targetOf } from './data-grants.ts'
import { dataGrant } from './tables.ts'

/** Where a mark stands in the lake: an area's every table, or one table of it. */
type LakeResource = LakePlace
/** Who a grant lets read: the readers' marks, and the owners' and administrators' whole lake. */
export type LakeReader = GrantTo | Readonly<{ kind: 'MANAGERS' }>
type LakeGrant = Readonly<{ resource: LakeResource; reader: LakeReader }>
/** Every lake mark of the company, and every table the Hub knows its lake may hold. */
type LakeMarks = Readonly<{
  marks: readonly Readonly<{
    reader: Exclude<LakeReader, { kind: 'MANAGERS' }>
    resource: LakeResource
  }>[]
  /** Where a mark may stand, or may have stood: each copied table, its treated side, each model. */
  tables: readonly TablePlace[]
}>
export type Reconciled = Readonly<{ granted: number; revoked: number; failed: number }>

/**
 * What the marks read of the copies and the treatment, given by the Hub's start: access imports
 * neither, since both reach it through the connectors (C4, C6).
 */
export type LakeSources = Readonly<{
  lakeOf(
    tx: ReadTx,
    companyId: CompanyId,
  ): Promise<Readonly<{ where: Where; lakeId: LakeId; ready: boolean }> | null>
  tablesOf(tx: ReadTx): Promise<readonly Readonly<{ id: LakeTableId; name: LakeTableName }>[]>
  modelsOf(tx: ReadTx): Promise<readonly Readonly<{ id: TreatmentModelId; name: LakeTableName }>[]>
  /** The companies the clock asks for: those with a connection, so with copies that may hold marks. */
  companies(database: Database): Promise<readonly CompanyId[]>
}>
export type LakeGrantDeps = Readonly<{
  database: Database
  grants: LakeGrants
  sources: LakeSources
  log: FailureLog
}>

const LAKE_KINDS = ['LAYER', 'LAKE_TABLE', 'TREATMENT_MODEL'] as const
// Lake Formation's listings run four at a time, as its batches (the study's M9).
const AT_ONCE = 4
/** The marks are made the grants' again each hour: what a trigger missed, or AWS undid, heals. */
const EVERY_HOUR_MS = 60 * 60_000
const TAGS = 'context.iam.principalTags'
/** What a session tag's value may hold (STS), and so all an expression ever quotes. */
const TAG_VALUE = /^[\p{L}\p{N}_.:/=+\-@]+$/u

function quoted(value: string): string {
  if (!TAG_VALUE.test(value)) throw new RangeError('not a session tag value')
  return `"${value}"`
}

function has(key: string): string {
  return `${TAGS}.hasTag(${quoted(key)})`
}

function is(key: string, value: string): string {
  return `${has(key)} && ${TAGS}.getTag(${quoted(key)}) == ${quoted(value)}`
}

/** The one writer of the Lake Formation condition; the company clause first (U1's expressions). */
export function conditionOf(companyId: CompanyId, reader: LakeReader): string {
  const company = is(TAG_COMPANY, companyId)
  switch (reader.kind) {
    case 'COMPANY':
      return company
    case 'TEAM':
      return `${company} && ${has(`${TAG_GROUP_PREFIX}${reader.teamId}`)}`
    case 'PERSON':
      return `${company} && ${is(TAG_READER, reader.personId)}`
    case 'MANAGERS':
      return `${company} && ${has(TAG_MANAGERS)}`
    default:
      return reader satisfies never
  }
}

function placeKey(place: LakePlace): string {
  return place.kind === 'AREA' ? place.area : `${place.area}.${place.table}`
}

function grantKey(grant: ConditionalGrant): string {
  return `${placeKey(grant.place)} ${grant.expression}`
}

/** The company's marks, and the owners' and administrators' read of every area. */
function desiredGrants(companyId: CompanyId, marks: LakeMarks): readonly LakeGrant[] {
  const managers = LAKE_LAYERS.map((area) => ({
    resource: { kind: 'AREA', area } as const,
    reader: { kind: 'MANAGERS' } as const,
  }))
  const byKey = new Map<string, LakeGrant>()
  for (const grant of [...marks.marks, ...managers]) {
    const key = grantKey({
      place: grant.resource,
      expression: conditionOf(companyId, grant.reader),
    })
    byKey.set(key, grant)
  }
  return [...byKey.values()]
}

type Row = typeof dataGrant.$inferSelect
type LakeKind = (typeof LAKE_KINDS)[number]
type Names = Readonly<{
  tables: ReadonlyMap<string, LakeTableName>
  models: ReadonlyMap<string, LakeTableName>
}>

/** Where each kind of lake row stands; a row whose table or model is not named stands nowhere. */
const RESOURCE: Record<LakeKind, (row: Row, names: Names) => LakeResource | null> = {
  LAYER: ({ layer }) => (layer === null ? null : { kind: 'AREA', area: layer }),
  LAKE_TABLE: ({ layer, lakeTableId }, { tables }) => {
    const table = lakeTableId === null ? undefined : tables.get(lakeTableId)
    if (table === undefined || layer === null || layer === 'negocio') return null
    return { kind: 'TABLE', area: layer, table }
  },
  TREATMENT_MODEL: ({ treatmentModelId }, { models }) => {
    const table = treatmentModelId === null ? undefined : models.get(treatmentModelId)
    return table === undefined ? null : { kind: 'TABLE', area: 'negocio', table }
  },
}

function isLakeKind(kind: Row['onKind']): kind is LakeKind {
  return LAKE_KINDS.some((each) => each === kind)
}

/** Every lake mark of the company, read with the names of its copied tables, treated tables and models. */
async function lakeMarksOf(
  sources: LakeSources,
  tx: ReadTx,
  companyId: CompanyId,
): Promise<LakeMarks> {
  const rows = await tx
    .select()
    .from(dataGrant)
    .where(and(eq(dataGrant.companyId, companyId), inArray(dataGrant.onKind, [...LAKE_KINDS])))
  const names: Names = {
    tables: new Map((await sources.tablesOf(tx)).map(({ id, name }) => [id, name])),
    models: new Map((await sources.modelsOf(tx)).map(({ id, name }) => [id, name])),
  }
  const marks = rows.flatMap((row) => {
    const resource = isLakeKind(row.onKind) ? RESOURCE[row.onKind](row, names) : null
    return resource === null ? [] : [{ reader: targetOf(row), resource }]
  })
  const tables: TablePlace[] = [
    ...[...names.tables.values()].flatMap((table) => [
      { kind: 'TABLE', area: 'current', table } as const,
      { kind: 'TABLE', area: 'tratado', table } as const,
    ]),
    ...[...names.models.values()].map(
      (table) => ({ kind: 'TABLE', area: 'negocio', table }) as const,
    ),
  ]
  return { marks, tables }
}

async function eachAtMost<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const answers: R[] = []
  let next = 0
  async function worker(): Promise<void> {
    for (let index = next++; index < items.length; index = next++) {
      const item = items[index]
      if (item !== undefined) answers[index] = await work(item)
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, worker))
  return answers
}

async function readMarks(deps: LakeGrantDeps, companyId: CompanyId) {
  const scope = { kind: 'COMPANY', companyId, personId: null } as const
  return deps.database.read(scope, async (tx) => {
    const lake = await deps.sources.lakeOf(tx, companyId)
    if (lake === null || !lake.ready) return null
    const at: LakeWhere = { ...lake.where, lake: lake.lakeId }
    return { at, marks: await lakeMarksOf(deps.sources, tx, companyId) }
  })
}

/**
 * The lake's grants made the marks' (dbt's `apply_grants`: diff what stands against what is wanted,
 * then grant and revoke). The marks are read in one short transaction and AWS is called outside
 * it. Only a grant under this company's clause is the marks' to revoke: the granter's own, the
 * readers' `DESCRIBE` and any other principal's stay.
 */
async function reconcileLake(
  deps: LakeGrantDeps,
  companyId: CompanyId,
): Promise<Reconciled | 'NO_LAKE'> {
  const read = await readMarks(deps, companyId)
  if (read === null) return 'NO_LAKE'
  const { at, marks } = read
  const sights = await deps.grants.see(at, marks.tables)
  const seen = marks.tables.filter((_, index) => sights[index] === 'SEEN')
  const absent = new Set(
    marks.tables.filter((_, index) => sights[index] === 'ABSENT').map(placeKey),
  )
  const areas = LAKE_LAYERS.map((area) => ({ kind: 'AREA', area }) as const)
  const places: LakePlace[] = [...areas, ...seen]
  const listings = await eachAtMost(places, (place) => deps.grants.list(at, place))
  const listed = new Set(places.filter((_, i) => listings[i]?.kind === 'DONE').map(placeKey))
  const company = conditionOf(companyId, { kind: 'COMPANY' })
  const found = listings
    .flatMap((listing) => (listing?.kind === 'DONE' ? listing.value : []))
    .filter(({ expression }) => expression === company || expression.startsWith(`${company} && `))
  const wanted = desiredGrants(companyId, marks).map((grant) => ({
    place: grant.resource,
    expression: conditionOf(companyId, grant.reader),
  }))
  const standing = new Map(found.map((grant) => [grantKey(grant), grant]))
  const wantedKeys = new Set(wanted.map(grantKey))
  const unknown = wanted.filter(
    ({ place }) => !listed.has(placeKey(place)) && !absent.has(placeKey(place)),
  )
  const toGrant = wanted.filter(
    (grant) =>
      listed.has(placeKey(grant.place)) && standing.get(grantKey(grant))?.permissions.length !== 2,
  )
  const toRevoke: ListedGrant[] = found.filter((grant) => !wantedKeys.has(grantKey(grant)))
  const [granted, revoked] = await Promise.all([
    toGrant.length === 0 ? { done: 0, failed: 0 } : deps.grants.grant(at, toGrant),
    toRevoke.length === 0 ? { done: 0, failed: 0 } : deps.grants.revoke(at, toRevoke),
  ])
  const reconciled = {
    granted: granted.done,
    revoked: revoked.done,
    failed: granted.failed + revoked.failed + unknown.length,
  }
  deps.log.info(
    { companyId, ...reconciled, tables: marks.tables.length, seen: seen.length },
    'LAKE_GRANTS_RECONCILED',
  )
  return reconciled
}

/**
 * The lake grants' one runner: a reconcile per company at a time (not `transactionLock`, which
 * would hold a transaction across AWS); an ask while one runs gives one more run after it, however
 * many arrive.
 */
export function createLakeGrants(deps: LakeGrantDeps) {
  const runs = new Map<CompanyId, { again: boolean; done: Promise<void> }>()
  function askReconcile(companyId: CompanyId): void {
    const running = runs.get(companyId)
    if (running !== undefined) {
      running.again = true
      return
    }
    const run = { again: false, done: Promise.resolve() }
    runs.set(companyId, run)
    run.done = (async () => {
      try {
        do {
          run.again = false
          await reconcileLake(deps, companyId).catch((error: unknown) =>
            logFailure(deps.log, databaseFailure(error)),
          )
        } while (run.again)
      } finally {
        runs.delete(companyId)
      }
    })()
  }
  async function askAll(): Promise<void> {
    for (const companyId of await deps.sources.companies(deps.database)) askReconcile(companyId)
  }
  /**
   * The conditions of the marks that stand on one table, company clause first: the treatment's task
   * puts them back after a rename erased them. The managers' read stands on the areas, which the
   * reconcile holds, so it is not here.
   */
  async function marksOfTables(tx: ReadTx, companyId: CompanyId) {
    const { marks } = await lakeMarksOf(deps.sources, tx, companyId)
    return (area: TablePlace['area'], table: LakeTableName): readonly string[] => {
      const conditions = marks
        .filter(
          ({ resource }) => resource.kind === 'TABLE' && placeKey(resource) === `${area}.${table}`,
        )
        .map(({ reader }) => conditionOf(companyId, reader))
      return [...new Set(conditions)].sort()
    }
  }
  return Object.freeze({
    askReconcile,
    marksOfTables,
    /** The Hub's clock: a pass over every company now, then each hour; it never keeps the Hub up. */
    everyHour(): void {
      function pass() {
        askAll().catch((error: unknown) => logFailure(deps.log, databaseFailure(error)))
      }
      pass()
      setInterval(pass, EVERY_HOUR_MS).unref()
    },
    /** Resolves when no reconcile runs: a test's wait, and the Hub's end. */
    async idle(): Promise<void> {
      while (runs.size > 0) await Promise.all([...runs.values()].map(({ done }) => done))
    },
  })
}
