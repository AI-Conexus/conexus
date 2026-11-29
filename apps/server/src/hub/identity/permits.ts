import { runWithRequestState } from '@better-auth/core/context'
import type { CompanyId, Role } from '@conexus/hub-api'
import { hasPermission } from 'better-auth/plugins'
import type { ReadTx } from '../../platform/database.ts'
import type { Auth } from './auth.ts'
import { adapterOver } from './auth.ts'
import { organizationWith } from './organization.ts'
import type { RoleSet } from './roles.ts'

/** What is asked of a role: each resource with its actions. */
export type Asked = Readonly<Record<string, readonly string[]>>

/**
 * Whether the role holds each statement in the company, by the library's own `hasPermission`: the
 * plugin's fixed roles joined with the company's stored rows, the answer the library's routes give
 * too. The stored rows are read through the library's adapter over the caller's transaction, so a
 * write reads, on its own connection, the rows it holds until it commits.
 */
export type Permits = (
  tx: ReadTx,
  asked: { companyId: CompanyId; role: Role; statements: readonly Asked[] },
) => Promise<boolean[]>

export function permitsOn(auth: Auth, roles: RoleSet): Permits {
  const options = organizationWith(roles)
  return async (tx, asked) => {
    const { logger } = await auth.$context
    const context = { adapter: adapterOver(auth, tx), logger }
    // The library keeps the company's roles for the request; one call reads them once.
    return runWithRequestState(new WeakMap(), async () => {
      const answers: boolean[] = []
      for (const [index, statement] of asked.statements.entries()) {
        const permissions = Object.fromEntries(
          Object.entries(statement).map(([resource, actions]) => [resource, [...actions]]),
        )
        answers.push(
          await hasPermission(
            {
              options,
              organizationId: asked.companyId,
              role: asked.role,
              permissions,
              useMemoryCache: index > 0,
            },
            // @ts-expect-error: better-auth 1.7.28 types the context parameter with an options type no configured auth's context matches (invariant); the function reads only context.adapter and context.logger.
            { context },
          ),
        )
      }
      return answers
    })
  }
}
