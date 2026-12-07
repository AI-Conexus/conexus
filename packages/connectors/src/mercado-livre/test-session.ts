import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import type {
  GrantAnswered,
  Operation,
  OperationId,
  ProviderAnswer,
  ProviderRequest,
} from '@conexus/connector-sdk'
import {
  AccountRef,
  authorizeUrl,
  codeRequest,
  inProbeOrder,
  readGrant,
  requestOf,
  toRequest,
} from '@conexus/connector-sdk'
import { answerOf, SENT_AT } from '@conexus/connector-sdk/testing'
import { mercadoLivre } from './definition.ts'
import type { mercadoLivreFake } from './fake.ts'

type Fake = ReturnType<typeof mercadoLivreFake>

/** The token endpoint's answer to a request the kit built, read by the kit. */
export async function grant(
  fake: Fake,
  request: Parameters<typeof toRequest>[1],
): Promise<GrantAnswered> {
  return readGrant(
    mercadoLivre.auth,
    await answerOf(await fake.handle(toRequest(mercadoLivre, request, null)), mercadoLivre.numbers),
  )
}

/** The person's trip to the authorization page of the double: the code they come back with, and the exchange of it with what is given. */
export async function startSignIn(fake: Fake) {
  const verifier = randomBytes(32).toString('base64url')
  const page = authorizeUrl(
    mercadoLivre.auth,
    {
      clientId: fake.app.clientId,
      redirectUri: fake.redirectUri,
      state: 's',
      challenge: createHash('sha256').update(verifier).digest('base64url'),
    },
    mercadoLivre.origin,
  )
  const back = new URL((await fake.handle(new Request(page))).headers.get('location') ?? '')
  const code = back.searchParams.get('code') ?? ''
  return {
    back,
    exchange: (a: { code?: string; verifier?: string; redirectUri?: string } = {}) =>
      grant(
        fake,
        codeRequest(mercadoLivre.auth, fake.app, {
          code: a.code ?? code,
          verifier: a.verifier ?? verifier,
          redirectUri: a.redirectUri ?? fake.redirectUri,
        }),
      ),
  }
}

/** A whole authorization of the account the double is set to. */
export async function authorize(fake: Fake): Promise<GrantAnswered> {
  return (await startSignIn(fake)).exchange()
}

/** The account the double is set to by default. */
export const ACCOUNT = { ref: AccountRef.parse('123456789') }

/** Every read, in probe order, from the answers before it: the request it built and the value it gave. */
export async function probeAll(fake: Fake): Promise<
  {
    operation: Operation<unknown, unknown>
    input: unknown
    request: ProviderRequest
    value: unknown
  }[]
> {
  const granted = await authorize(fake)
  assert.equal(granted.kind, 'OK')
  if (granted.kind !== 'OK') return []
  const earlier = new Map<OperationId, unknown>()
  const done = []
  for (const operation of inProbeOrder(mercadoLivre)) {
    const input = operation.probe(earlier)
    if (input === null) continue
    const request = requestOf(operation, input, ACCOUNT, SENT_AT)
    const answered = operation.answer(
      await answerOf(
        await fake.handle(toRequest(mercadoLivre, request, granted.accessToken)),
        mercadoLivre.numbers,
      ),
    )
    assert.equal(answered.kind, 'OK', operation.id)
    if (answered.kind !== 'OK') continue
    earlier.set(operation.id, answered.value)
    done.push({ operation, input, request, value: answered.value })
  }
  return done
}

/** A read of the double with a key. */
export async function getWith(
  fake: Fake,
  path: `/${string}`,
  key: string,
): Promise<ProviderAnswer> {
  const request = { method: 'GET', path, query: {}, body: undefined } as const
  return answerOf(await fake.handle(toRequest(mercadoLivre, request, key)), mercadoLivre.numbers)
}
