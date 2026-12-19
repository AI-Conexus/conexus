// U2: the Plan an integrator proposes, its digest, and the recorded approval of that exact digest.
import { ConnectorId } from '@conexus/connector-sdk'
import { z } from 'zod'
import { digestOf, Refused } from './canonical.ts'
import type { Inventory, Pins } from './source.ts'
import { Evidence, Hex, OperationName, snapshot } from './source.ts'

const Text = z.strictObject({ 'pt-BR': z.string().min(1), en: z.string().min(1) })
const Paging = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('NONE') }),
  z.strictObject({
    kind: z.literal('CURSOR'),
    cursorParam: z.string().min(1),
    limitParam: z.string().min(1),
    next: z.string().min(1),
    max: z.number().int().min(1).max(1000),
  }),
  // The next page is a full URL: in the body field `next`, or, with no `next`, in the `Link` header (RFC 8288).
  // `base` is the path the next link may sit under when the provider's route changes (GitHub's /repos -> /repositories).
  z.strictObject({
    kind: z.literal('LINK'),
    limitParam: z.string().min(1),
    next: z.string().min(1).optional(),
    max: z.number().int().min(1).max(1000),
    base: z
      .string()
      .regex(/^\/[^?#]*$/)
      .optional(),
  }),
])
const Contract = z.strictObject({
  id: OperationName,
  subject: z.string().regex(/^[a-z]+$/),
  route: z.string().startsWith('/'),
  label: Text,
  summary: Text,
  rows: z.string().min(1),
  paging: Paging,
})

export const Brief = z.strictObject({
  connector: z.strictObject({ id: ConnectorId, name: z.string().min(1) }),
  intent: z.enum(['LIVE', 'LAKE']),
  authorization: z.string().min(1),
  operations: z.array(Contract).min(1),
})
export type Brief = z.infer<typeof Brief>

const Evidenced = {
  source: z.string(),
  evidence: Evidence,
  ref: z.string(),
  evidenceDigest: Hex,
}
// A ready operation always stands on evidence; one held for review carries it only when it has some.
const PlanOperation = z.discriminatedUnion('state', [
  Contract.extend({ ...Evidenced, state: z.literal('ready') }),
  Contract.extend({
    ...z.object(Evidenced).partial().shape,
    state: z.literal('review'),
    reason: z.string(),
  }),
])
export const Plan = z.strictObject({
  version: z.literal(1),
  connector: Brief.shape.connector,
  intent: Brief.shape.intent,
  authorization: z.string(),
  sources: z.array(
    z.strictObject({
      id: z.string(),
      repo: z.string(),
      commit: z.string(),
      path: z.string(),
      sha256: Hex,
    }),
  ),
  operations: z.array(PlanOperation).min(1),
  // Not part of the digest: what a new plan changes against the one before it.
  changes: z
    .strictObject({
      previous: Hex,
      affected: z.array(z.string()),
      unchanged: z.array(z.string()),
      added: z.array(z.string()),
      removed: z.array(z.string()),
    })
    .optional(),
  digest: Hex,
})
export type Plan = z.infer<typeof Plan>

export const Approval = z.strictObject({
  plan: Hex,
  base: z.string().regex(/^[0-9a-f]{40}$/),
  approver: z.string().min(1),
  card: z
    .string()
    .regex(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/(issues|pull)\/\d+#issuecomment-\d+$/),
})
export type Approval = z.infer<typeof Approval>

function digestedBody({ digest, changes, ...body }: Plan) {
  return body
}

type PlanOperation = Plan['operations'][number]
export type Ready = Extract<PlanOperation, { state: 'ready' }>

export function readyOf(plan: Plan): Ready[] {
  return plan.operations.filter((operation): operation is Ready => operation.state === 'ready')
}

function operationOf(contract: Brief['operations'][number], pins: Pins, inventory: Inventory) {
  const found = pins.operations.find((operation) => operation.id === contract.id)
  const seen = inventory.operations.find((operation) => operation.id === contract.id)
  if (found === undefined || seen === undefined)
    return { ...contract, state: 'review' as const, reason: 'no evidence in the pins file' }
  const evidenced = {
    source: found.source,
    evidence: found.evidence,
    ref: seen.ref,
    evidenceDigest: seen.digest,
  }
  if (found.status === 'review')
    return {
      ...contract,
      ...evidenced,
      state: 'review' as const,
      reason: found.reason ?? 'the pins file holds it for review',
    }
  return { ...contract, ...evidenced, state: 'ready' as const }
}

function ids(list: { id: string }[]): string[] {
  return list.map(({ id }) => id)
}

export function makePlan(brief: Brief, pins: Pins, inventory: Inventory, previous?: Plan): Plan {
  if (brief.connector.id !== pins.connector.id)
    throw new Refused(
      `the brief is for ${brief.connector.id} and the pins file for ${pins.connector.id}`,
    )
  const operations = brief.operations.map((contract) => operationOf(contract, pins, inventory))
  const body = {
    version: 1 as const,
    connector: brief.connector,
    intent: brief.intent,
    authorization: brief.authorization,
    sources: pins.sources.map(({ kind, ...pin }) => pin),
    operations,
  }
  const plan: Plan = { ...body, digest: digestOf(body) }
  if (previous === undefined) return plan
  const was = new Map(previous.operations.map((operation) => [operation.id, operation]))
  const kept = operations.filter(({ id }) => was.has(id))
  const unchanged = kept.filter(
    (operation) => digestOf(operation) === digestOf(was.get(operation.id)),
  )
  return {
    ...plan,
    changes: {
      previous: previous.digest,
      affected: ids(kept.filter((operation) => !unchanged.includes(operation))),
      unchanged: ids(unchanged),
      added: ids(operations.filter(({ id }) => !was.has(id))),
      removed: ids(
        previous.operations.filter(({ id }) => !operations.some((next) => next.id === id)),
      ),
    },
  }
}

/** The approval must name this plan, as written, on the commit the work is composed on. */
export function checkApproval(plan: Plan, approval: Approval, head: string): void {
  if (digestOf(digestedBody(plan)) !== plan.digest)
    throw new Refused('the plan was edited after its digest was written; plan again')
  if (approval.plan !== plan.digest)
    throw new Refused(
      `approval is for plan ${approval.plan.slice(0, 12)}, plan is ${plan.digest.slice(0, 12)}`,
    )
  if (approval.base !== head)
    throw new Refused(
      `base moved: approved ${approval.base.slice(0, 12)}, HEAD ${head.slice(0, 12)}`,
    )
}

/** The sources and the evidence must still be what the plan was written from. */
export function checkFresh(plan: Plan, pins: Pins, dir: string): void {
  const inventory = snapshot(pins, dir)
  for (const pin of plan.sources) {
    const now = pins.sources.find(({ id }) => id === pin.id)
    if (now?.sha256 !== pin.sha256 || now.commit !== pin.commit)
      throw new Refused(`source pin changed: ${pin.id}; re-plan`)
  }
  for (const operation of plan.operations) {
    if (operation.evidenceDigest === undefined) continue
    const now = inventory.operations.find(({ id }) => id === operation.id)
    if (now?.digest !== operation.evidenceDigest)
      throw new Refused(`evidence of ${operation.id} changed since the plan; re-plan`)
  }
}
