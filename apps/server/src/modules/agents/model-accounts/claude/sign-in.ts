// Copyright (c) 2025 Kepler Software, Inc. Licensed under the Apache License, Version 2.0; a copy is
// in THIRD_PARTY_LICENSE.txt beside this file.
// From @mastra/code-sdk 1.14.0, dist/auth/providers/anthropic.js with dist/auth/pkce.js and
// dist/auth/authorization-input.js. Changed: TypeScript, node:crypto for PKCE, only the start, the
// trade and the refresh, the reply checked, and a refusal that carries the vendor's status.

import { createHash, randomBytes } from 'node:crypto'
import { ProviderId } from '@conexus/contracts'
import { z } from 'zod'
import { Credential } from '../../../../infra/crypto/seal.ts'
import { Failure } from '../../../../infra/failure.ts'
import type { SignInFlow } from '../sign-ins.ts'
import type { SubscriptionTokens } from '../subscription-store.ts'
import { SubscriptionRefusal, vendorRefused } from '../subscription-store.ts'

const CLIENT_ID = '9d1c250a-e61b-44d9-88ed-5944d1962f5e'
const AUTHORIZE_URL = 'https://claude.ai/oauth/authorize'
const TOKEN_URL = 'https://console.anthropic.com/v1/oauth/token'
const REDIRECT_URI = 'https://console.anthropic.com/oauth/code/callback'
const SCOPES = 'org:create_api_key user:profile user:inference'
// The package's deadline for the trade (code C57).
const EXCHANGE_TIMEOUT_MS = 15_000
// The vendor's expiry, five minutes early, as the package keeps it.
const EARLY_MS = 300_000

const TokenReply = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.number().positive(),
})

function startAnthropicLogin(): { url: string; verifier: string } {
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const params = new URLSearchParams({
    code: 'true',
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    scope: SCOPES,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: verifier,
  })
  return { url: `${AUTHORIZE_URL}?${params}`, verifier }
}

/** What the person pasted: the callback address, the page's `code#state`, a query, or a code. */
function parseAuthorizationInput(input: string): { code?: string; state?: string } {
  const value = input.trim()
  if (value === '') return {}
  if (URL.canParse(value)) {
    const { searchParams } = new URL(value)
    return {
      code: searchParams.get('code') ?? undefined,
      state: searchParams.get('state') ?? undefined,
    }
  }
  if (value.includes('#')) {
    const [code, state] = value.split('#', 2)
    return { code, state }
  }
  if (value.includes('code=')) {
    const params = new URLSearchParams(value)
    return { code: params.get('code') ?? undefined, state: params.get('state') ?? undefined }
  }
  return { code: value }
}

async function tokensOf(response: Response): Promise<SubscriptionTokens> {
  const tokens = TokenReply.parse(await response.json())
  return {
    refresh: tokens.refresh_token,
    access: tokens.access_token,
    expires: Date.now() + tokens.expires_in * 1000 - EARLY_MS,
  }
}

/** Trades the refresh token for new tokens (`refreshAnthropicToken`, `anthropic.ts:130`). */
export async function refreshAnthropicTokens({
  refresh,
}: SubscriptionTokens): Promise<SubscriptionTokens> {
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    signal: AbortSignal.timeout(EXCHANGE_TIMEOUT_MS),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'refresh_token',
      client_id: CLIENT_ID,
      refresh_token: refresh,
    }),
  })
  if (!response.ok) throw new SubscriptionRefusal('REFRESH_REFUSED', response.status)
  return tokensOf(response)
}

/** Trades the pasted code for the subscription's tokens with the verifier `start` gave. */
async function completeAnthropicLogin(input: string, verifier: string) {
  const { code, state } = parseAuthorizationInput(input)
  if (!code) throw new SubscriptionRefusal('MISSING_CODE')
  if (!state || state !== verifier) throw new SubscriptionRefusal('STATE_MISMATCH')
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    signal: AbortSignal.timeout(EXCHANGE_TIMEOUT_MS),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'authorization_code',
      client_id: CLIENT_ID,
      code,
      state,
      redirect_uri: REDIRECT_URI,
      code_verifier: verifier,
    }),
  })
  if (!response.ok) throw new SubscriptionRefusal('EXCHANGE_REFUSED', response.status)
  return tokensOf(response)
}

// A wrong, used or late code is the person's to fix; a 408, a 429, a 5xx, no answer or a malformed
// reply is the vendor down (502).
// How long the Hub keeps a started Claude sign-in's verifier for its code (decision 0049).
const CODE_SECONDS = 600

function failureOf(error: unknown): Failure {
  const refused =
    error instanceof SubscriptionRefusal &&
    (error.status === undefined || vendorRefused(error.status))
  const details = { provider: 'anthropic' }
  return refused
    ? new Failure('MODEL_ACCOUNT_REFUSED', { details, cause: error })
    : new Failure('MODEL_ACCOUNT_UNAVAILABLE', { details, cause: error })
}

/**
 * The Claude subscription's paste-code sign-in (decision 0049, criterion 2): the PKCE verifier is
 * what waits, sealed; the trade gives `refresh`, `access` and `expires`, sealed whole.
 */
export function claudeSignIn(): SignInFlow {
  return {
    provider: ProviderId.parse('anthropic'),
    seconds: CODE_SECONDS,
    async start() {
      const { url, verifier } = startAnthropicLogin()
      return { url, pending: Credential.parse(verifier) }
    },
    async complete(pending, code) {
      try {
        const credentials = await completeAnthropicLogin(code, pending.reveal())
        return Credential.parse(JSON.stringify(credentials))
      } catch (error) {
        throw failureOf(error)
      }
    },
  }
}
