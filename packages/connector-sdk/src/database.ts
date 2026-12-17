import { z } from 'zod'
import type { Credential, Field } from './auth.ts'
import { oneLine } from './auth.ts'
import { ConnectorId } from './definition.ts'
import type { LocalizedText } from './text.ts'
import { assertLocalized } from './text.ts'

/** The dialects the copy's database task reads: this list is their one owner. */
export const DATABASE_DIALECTS = ['postgresql+psycopg'] as const
export type DatabaseDialect = (typeof DATABASE_DIALECTS)[number]

/** What a company types to link a database; `port` may be left out, and then `defaultPort` is read. */
export type DatabaseFields = Readonly<
  Record<'host' | 'port' | 'database' | 'user' | 'password', Field>
>

/**
 * A system the copy reads straight from its database, not through the kit's HTTP calls. It has no
 * `origin`, `operations`, `check` or `auth`: a database source serves no live call.
 */
export type DatabaseSource = Readonly<{
  family: 'DATABASE'
  id: ConnectorId // the same brand as a connector's: a connection's `connector_id` names one or the other
  name: string
  version: `${number}.${number}.${number}`
  category: LocalizedText
  summary: LocalizedText
  logo: string
  dialect: DatabaseDialect
  defaultPort: number // the dialect's usual port; the company may type another in `fields.port`
  fields: DatabaseFields
  credential: z.ZodType<Credential> // strict, from `fields`
}>

const Version = z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/)
const Port = z.number().int().min(1).max(65535)

/** A host name or an IPv4 address: no port, slash, comma or space (libpq reads a comma as a list of hosts and a slash as a socket directory). */
const HOST =
  /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/

function credentialOf(fields: DatabaseFields, defaultPort: number): z.ZodType<Credential> {
  function text(name: keyof DatabaseFields) {
    return z.string().min(1).max(fields[name].maxLength).regex(oneLine)
  }
  const port = text('port')
    .regex(/^[1-9]\d*$/)
    .refine((value) => Port.safeParse(Number(value)).success)
    .default(String(defaultPort))
  return z.strictObject({
    host: text('host').regex(HOST),
    port,
    database: text('database'),
    user: text('user'),
    password: text('password'),
  })
}

/** Takes `id` as a plain string and brands it; throws on a bad version, a dialect off `DATABASE_DIALECTS`, a `defaultPort` that is not a whole number from 1 to 65535, or a text empty in one of its languages. */
export function defineDatabaseSource(
  source: Omit<DatabaseSource, 'family' | 'id' | 'credential'> & { id: string },
): DatabaseSource {
  Version.parse(source.version)
  if (!DATABASE_DIALECTS.includes(source.dialect))
    throw new Error(`Dialect not supported in ${source.id}: ${String(source.dialect)}`)
  if (!Port.safeParse(source.defaultPort).success)
    throw new Error(`Port out of range in ${source.id}: ${String(source.defaultPort)}`)
  assertLocalized(source.id, 'category', source.category)
  assertLocalized(source.id, 'summary', source.summary)
  for (const [name, { label, help }] of Object.entries(source.fields)) {
    assertLocalized(source.id, `fields.${name}.label`, label)
    assertLocalized(source.id, `fields.${name}.help.text`, help.text)
  }
  return Object.freeze({
    ...source,
    id: ConnectorId.parse(source.id),
    family: 'DATABASE',
    credential: credentialOf(source.fields, source.defaultPort),
  })
}
