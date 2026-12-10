import { LakeTableName } from '@conexus/hub-api'
import { z } from 'zod'
import type { ConditionalGrant, LakeGrants, LakePlace, LakeWhere, ListedGrant } from './aws.ts'
import { GrantArea } from './aws.ts'

type Call = 'see' | 'list' | 'grant' | 'revoke'
const LakePlaceOf = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('AREA'), area: GrantArea }),
  z.object({ kind: z.literal('TABLE'), area: GrantArea, table: LakeTableName }),
])

function placeKey(place: LakePlace): string {
  return place.kind === 'AREA' ? place.area : `${place.area}.${place.table}`
}

function lakeOfMemory() {
  const calls: { call: Call; lake: string }[] = []
  const held: PromiseWithResolvers<void>[] = []
  const state: {
    holding: boolean
    failing: boolean
    blind: string | false
    running: number
    mostAtOnce: number
  } = {
    holding: false,
    failing: false,
    blind: false,
    running: 0,
    mostAtOnce: 0,
  }
  return {
    tables: new Set<string>(),
    grants: new Map<string, ListedGrant>(),
    calls,
    held,
    state,
  }
}
type Memory = ReturnType<typeof lakeOfMemory>

function keyOf(at: LakeWhere, grant: ConditionalGrant): string {
  return `${at.lake} ${placeKey(grant.place)} ${grant.expression}`
}

async function entered<T>(memory: Memory, call: Call, at: LakeWhere, work: () => T): Promise<T> {
  memory.calls.push({ call, lake: at.lake })
  if (memory.state.failing) throw new Error('the adapter failed')
  if (memory.state.holding) {
    const wait = Promise.withResolvers<void>()
    memory.held.push(wait)
    await wait.promise
  }
  return work()
}

function portOn(memory: Memory): LakeGrants {
  const { tables, grants, state } = memory
  return {
    async see(at, asked) {
      state.running += 1
      state.mostAtOnce = Math.max(state.mostAtOnce, state.running)
      try {
        return await entered(memory, 'see', at, () => ({
          sights: asked.map((table) => {
            if (state.blind !== false) return 'FAILED' as const
            return tables.has(`${at.lake} ${placeKey(table)}`)
              ? ('SEEN' as const)
              : ('ABSENT' as const)
          }),
          codes: state.blind === false ? [] : [state.blind],
        }))
      } finally {
        state.running -= 1
      }
    },
    list: (at, place) =>
      entered(memory, 'list', at, () => ({
        kind: 'DONE' as const,
        value: [...grants]
          .filter(([key]) => key.startsWith(`${at.lake} ${placeKey(place)} `))
          .map(([, grant]) => grant),
      })),
    grant: (at, asked) =>
      entered(memory, 'grant', at, () => {
        for (const grant of asked)
          grants.set(keyOf(at, grant), { ...grant, permissions: ['SELECT', 'DESCRIBE'] })
        return { done: asked.length, failed: 0, codes: [] }
      }),
    revoke: (at, asked) =>
      entered(memory, 'revoke', at, () => {
        for (const grant of asked) grants.delete(keyOf(at, grant))
        return { done: asked.length, failed: 0, codes: [] }
      }),
  }
}

/**
 * The Lake Formation of memory (T14) that answers as the adapter does: each lake's tables, and its
 * conditional grants by place and expression. Each call is recorded; `hold` keeps the next calls
 * until released, and `fail` makes them throw, as an adapter with a defect would.
 */
export function fakeLakeGrants() {
  const memory = lakeOfMemory()
  const { tables, grants, calls, held, state } = memory
  return {
    grants: portOn(memory),
    calls,
    /** The lake has these tables, as `area.table`. */
    seedTables(lake: string, ...names: string[]) {
      for (const name of names) tables.add(`${lake} ${name}`)
    },
    /** A grant some other hand left in the lake, on an area or `area.table`. */
    plant(
      lake: string,
      where: string,
      expression: string,
      permissions: ListedGrant['permissions'] = ['SELECT', 'DESCRIBE'],
    ) {
      const [area = '', table] = where.split('.')
      const place = table === undefined ? { kind: 'AREA', area } : { kind: 'TABLE', area, table }
      grants.set(`${lake} ${where} ${expression}`, {
        ...{ place: LakePlaceOf.parse(place), expression, permissions },
      })
    },
    /** The permissions of one standing grant, as `place expression`. */
    permissionsOf: (lake: string, key: string) => grants.get(`${lake} ${key}`)?.permissions,
    /** The grants standing in the lake, each as `place expression`. */
    standing(lake: string): string[] {
      return [...grants.keys()]
        .filter((key) => key.startsWith(`${lake} `))
        .map((key) => key.slice(lake.length + 1))
        .sort()
    },
    /** The next calls wait until `release`; `arrived` says how many wait. */
    hold() {
      state.holding = true
    },
    arrived: () => held.length,
    release() {
      state.holding = false
      for (const wait of held.splice(0)) wait.resolve()
    },
    fail(failing = true) {
      state.failing = failing
    },
    /** The granter's own grant on a table fails with this error code, so its grants cannot be seen. */
    blind(code: string | false = 'InvalidInputException') {
      state.blind = code
    },
    /** The most reconciles that looked at the lake at the same time. */
    mostAtOnce: () => state.mostAtOnce,
  }
}
