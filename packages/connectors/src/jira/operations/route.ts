import type { Account, Answered, ProviderAnswer, Rows } from '@conexus/connector-sdk'
import { nativeOf, shapeOf } from '@conexus/connector-sdk'
import type { z } from 'zod'
import { atlassianFailureOf, atlassianLocated } from '../../atlassian.ts'

/**
 * A Jira REST path on the gateway: `/ex/jira/{cloudid}/rest/api/3/...`, where the cloud id is the
 * connection's site, the `ref` its login read (developer.atlassian.com/cloud/jira/platform/oauth-2-3lo-apps/,
 * "Construct the request URL").
 */
export function siteRoute(account: Account, path: `/${string}`): `/${string}` {
  if (account.ref === null) throw new Error('A Jira read needs the site of its connection')
  return `/ex/jira/${account.ref}/rest/api/3${path}`
}

/** The answer of a list: Jira's refusal first, then the page through `output`, or unreadable. */
export function rowsOf(output: z.ZodType<Rows>) {
  return (answer: ProviderAnswer): Answered<Rows> => {
    const failure = atlassianFailureOf(answer)
    if (failure) return failure
    const parsed = output.safeParse(answer.body)
    if (!parsed.success)
      return {
        kind: 'UNREADABLE',
        native: {
          ...nativeOf(answer, atlassianLocated),
          reason: shapeOf(parsed.error, answer.body),
        },
      }
    return parsed.data.linhas.length === 0
      ? { kind: 'OK', value: parsed.data, empty: true }
      : { kind: 'OK', value: parsed.data }
  }
}
