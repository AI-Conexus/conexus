// What an app's typed client reads of the kit (`@conexus/connectors/calls`): the app takes types
// only (rule `app-reads-kit-types-only`), so its bundle carries no line of the kit (security S36).

import type { Operation } from '@conexus/connector-sdk'
import type { z } from 'zod'
import type { mercadoLivreReads } from './mercado-livre/operations/index.ts'
import type { sankhyaReads } from './sankhya/operations/index.ts'

// A brand (sankhya/door.ts, ReadSql) is the kit's own check: the app writes the plain string, and the Hub parses it.
type Unbranded<T> = T extends string & z.$brand<string>
  ? string
  : T extends object
    ? { [K in keyof T]: Unbranded<T[K]> }
    : T

type ReadsOf<R> = {
  readonly [K in keyof R]: R[K] extends Operation<infer I, infer O>
    ? Readonly<{ input: Unbranded<I>; output: O }>
    : never
}

/** Each connector's reads by operation id, with the input the app sends and the value an `OK` carries. */
export type ConnectorReads = Readonly<{
  sankhya: ReadsOf<typeof sankhyaReads>
  'mercado-livre': ReadsOf<typeof mercadoLivreReads>
}>

/** The `perProject` of each connector apps read, as its definition declares it: a value, so a test holds the two equal. */
export const PER_PROJECT = {
  sankhya: 'one',
  'mercado-livre': 'many',
} as const satisfies Record<keyof ConnectorReads, 'one' | 'many'>
export type PerProject = typeof PER_PROJECT
