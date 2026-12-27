import { createHash } from 'node:crypto'
import { AthenaClient } from '@aws-sdk/client-athena'
import { fromTemporaryCredentials } from '@aws-sdk/credential-providers'
import type { CompanyId, LakeFolder, LakeLayer, LakeTableName, PersonId } from '@conexus/contracts'
import { z } from 'zod'
import type { AwsRegion } from '../config/aws.ts'
import type { LakeId } from './aws-names.ts'
import { readerRoleArn, TAG_COMPANY, TAG_READER } from './aws-names.ts'

/** What one mark on the lake covers: a whole layer, a folder of it, or one table. */
export type LakeContainer =
  | Readonly<{ kind: 'LAYER'; layer: LakeLayer }>
  | Readonly<{ kind: 'FOLDER'; layer: LakeLayer; folder: LakeFolder }>
  | Readonly<{ kind: 'TABLE'; layer: LakeLayer; name: LakeTableName }>

/** STS refuses an inline session policy past 2,048 characters of plaintext (AssumeRole `Policy`). */
const SessionPolicy = z.string().max(2_048).brand('SessionPolicy')
export type SessionPolicy = z.infer<typeof SessionPolicy>

/** How a read enters the reader: with the role alone (an owner or an administrator), or narrowed by a policy. */
export type ReaderAccess =
  | Readonly<{ kind: 'ALL' }>
  | Readonly<{ kind: 'POLICY'; text: SessionPolicy }>

// Glue checks the catalog and the database before the table, so both stay open; the tables are
// what narrows (the #1647 study, 46 SQL forms, no denied table read or listed).
const CATALOG = 'arn:aws:glue:*:*:catalog*'
const DATABASES = 'arn:aws:glue:*:*:database/*'

function patternOf(container: LakeContainer): string {
  const layer = `arn:aws:glue:*:*:table/*/${container.layer}/`
  switch (container.kind) {
    case 'LAYER':
      return `${layer}*`
    case 'FOLDER':
      return `${layer}${container.folder}__*`
    case 'TABLE':
      return `${layer}${container.name}`
    default:
      return container satisfies never
  }
}

/**
 * The session policy of these containers, compact and strict: every action the role allows except
 * Glue's, and Glue's reads only on the containers' tables. The patterns are sorted, so equal reaches
 * give equal text.
 */
export function policyOf(
  containers: readonly LakeContainer[],
): Readonly<{ kind: 'FITS'; text: SessionPolicy }> | Readonly<{ kind: 'TOO_LARGE' }> {
  const tables = [...new Set(containers.map(patternOf))].toSorted()
  const text = JSON.stringify({
    Version: '2012-10-17',
    Statement: [
      { Effect: 'Allow', NotAction: 'glue:*', Resource: '*' },
      { Effect: 'Allow', Action: 'glue:Get*', Resource: [CATALOG, DATABASES, ...tables] },
    ],
  })
  const policy = SessionPolicy.safeParse(text)
  return policy.success ? { kind: 'FITS', text: policy.data } : { kind: 'TOO_LARGE' }
}

/** Where a read runs: the lake, whose reader role the company's session of that lake enters. */
export type ReaderWhere = Readonly<{
  company: CompanyId
  account: string
  region: AwsRegion
  lake: LakeId
}>

type Credentials = ReturnType<typeof fromTemporaryCredentials>
/** What the reader's clients, Athena's and the STS one that enters the role, share. */
type ClientConfig = Readonly<{
  endpoint?: string
  requestHandler?: NonNullable<
    Parameters<typeof fromTemporaryCredentials>[0]['clientConfig']
  >['requestHandler']
}>

/** The Hub's own session of a company and a lake, which the reader role is entered from. */
export type HubCredentials = (company: CompanyId, lake: LakeId, region: AwsRegion) => Credentials

/** Sessions kept at once; the least recently read leaves first. */
const READERS_KEPT = 256
/** The shortest session AssumeRole grants, as the Hub's own. */
const SESSION_SECONDS = 900

function keyOf(lake: LakeId, personId: PersonId, access: ReaderAccess): string {
  const policy =
    access.kind === 'ALL' ? 'ALL' : createHash('sha256').update(access.text).digest('hex')
  return `${lake} ${personId} ${policy}`
}

/**
 * The reader of a lake, entered with the company and the person's tags and, unless `ALL`, the
 * session policy. A client is kept under its lake, its person and its policy: a session's tags are
 * fixed when it is entered, so a client shared by two people would name the first in AWS's record;
 * a removed mark changes the policy, so the next read enters a new session, and an old one, which
 * still reads what it was given, is never handed out again. The client enters at its first call and
 * again when its session nears its end.
 */
export function readersOf(of: {
  hubCredentials: HubCredentials
  client: ClientConfig
  kept?: number
}): (at: ReaderWhere, personId: PersonId, access: ReaderAccess) => AthenaClient {
  const readers = new Map<string, AthenaClient>()
  const kept = of.kept ?? READERS_KEPT
  return function readerOf(at, personId, access) {
    const key = keyOf(at.lake, personId, access)
    const known = readers.get(key)
    readers.delete(key)
    const reader = known ?? clientOf(at, personId, access)
    readers.set(key, reader)
    // Not `destroy()`: every reader shares one handler, so it would cut other askers' sockets.
    const [oldest] = readers.keys()
    if (readers.size > kept && oldest !== undefined) readers.delete(oldest)
    return reader
  }
  function clientOf(at: ReaderWhere, personId: PersonId, access: ReaderAccess): AthenaClient {
    const config = { ...of.client, region: at.region }
    const credentials = fromTemporaryCredentials({
      params: {
        RoleArn: readerRoleArn(at.account, at.lake),
        RoleSessionName: `hub-${at.company}`,
        Tags: [
          { Key: TAG_COMPANY, Value: at.company },
          { Key: TAG_READER, Value: personId },
        ],
        DurationSeconds: SESSION_SECONDS,
        ...(access.kind === 'POLICY' ? { Policy: access.text } : {}),
      },
      masterCredentials: of.hubCredentials(at.company, at.lake, at.region),
      clientConfig: config,
    })
    return new AthenaClient({ ...config, credentials })
  }
}
