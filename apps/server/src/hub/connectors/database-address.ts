import { lookup } from 'node:dns/promises'
import { BlockList, isIPv4 } from 'node:net'
import type { DatabaseSource } from '@conexus/connectors'
import { z } from 'zod'
import { Failure } from '../../platform/failure.ts'

// The IPv4 ranges no host of the internet has (IANA's special-purpose registry, multicast and reserved).
const NOT_PUBLIC = new BlockList()
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  NOT_PUBLIC.addSubnet(network, prefix)

/** The IPv4 addresses a name resolves to; none when it has none. */
export type Lookup4 = (host: string) => Promise<readonly string[]>

export const lookup4: Lookup4 = async (host) => {
  try {
    return (await lookup(host, { family: 4, all: true })).map((found) => found.address)
  } catch (error) {
    if (error instanceof Error && 'code' in error && typeof error.code === 'string') return []
    throw error
  }
}

/** The port the copy's network leaves by to the internet (`infra/aws/lib/copy.ts`). */
const DIRECT_PORT = '5432'

/** Through the internet the address must be public; through the bridge it is the company's own. */
export async function assertPublic(
  deps: Readonly<{ lookup4: Lookup4 }>,
  fields: DatabaseLogin,
): Promise<void> {
  if (fields.port !== DIRECT_PORT) throw new Failure('PORT_NOT_REACHABLE')
  const addresses = isIPv4(fields.host) ? [fields.host] : await deps.lookup4(fields.host)
  if (addresses.length === 0) throw new Failure('ADDRESS_NOT_IPV4')
  if (addresses.some((address) => NOT_PUBLIC.check(address)))
    throw new Failure('ADDRESS_NOT_PUBLIC')
}

export const DatabaseLogin = z.intersection(
  z.record(z.string(), z.string()),
  z.object({ host: z.string(), port: z.string() }),
)
export type DatabaseLogin = z.infer<typeof DatabaseLogin>

/** The pasted fields, trimmed, by the source's schema; a bad address has its own answer. */
export function pastedOf(
  source: DatabaseSource,
  credential: Record<string, string>,
): DatabaseLogin {
  const trimmed = Object.fromEntries(
    Object.entries(credential)
      .map(([name, value]) => [name, name === 'password' ? value : value.trim()])
      .filter(([name, value]) => name !== 'port' || value !== ''),
  )
  const parsed = source.credential.safeParse(trimmed)
  if (parsed.success) return DatabaseLogin.parse(parsed.data)
  if (parsed.error.issues.some((issue) => issue.path[0] === 'host'))
    throw new Failure('ADDRESS_MALFORMED')
  throw new Failure('CONNECTION_CREDENTIAL_INVALID')
}
