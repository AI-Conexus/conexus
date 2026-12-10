import { AthenaClient } from '@aws-sdk/client-athena'
import { fromTemporaryCredentials } from '@aws-sdk/credential-providers'
import type { CompanyId, PersonId, TeamId } from '@conexus/hub-api'
import type { NodeHttpHandler } from '@smithy/node-http-handler'
import type { LakeId } from './aws-names.ts'
import {
  readerRoleArn,
  TAG_COMPANY,
  TAG_GROUP_PREFIX,
  TAG_MANAGERS,
  TAG_READER,
} from './aws-names.ts'
import type { AwsRegion } from './config-aws.ts'
import type { FailureLog } from './failure.ts'

/**
 * The most teams a reader's session carries: STS takes 50 tags, and the company and the person
 * take two (card #1647, U1: 48 groups assumed, 49 refused).
 */
export const MAX_TEAMS = 48
/** A reader's session is cached for this many askers at once; the oldest asker's leaves first. */
const READERS_KEPT = 256
/** The shortest session AssumeRole grants, as the Hub's own. */
const SESSION_SECONDS = 900

/**
 * Who asks, as the reader role reads it (decision 0078): the company and the person, and either the
 * managers' mark (an owner or an administrator) or one tag per team of a member.
 */
export type ReaderTags = Readonly<{
  companyId: CompanyId
  personId: PersonId
  as: Readonly<{ kind: 'MANAGER' } | { kind: 'MEMBER'; teams: readonly TeamId[] }>
}>

/** Where a read runs: the lake, whose reader role the company's session of that lake enters. */
export type ReaderWhere = Readonly<{
  company: CompanyId
  account: string
  region: AwsRegion
  lake: LakeId
}>

/** The Hub's own session of a company and a lake, which the reader role is entered from. */
export type HubCredentials = (
  company: string,
  lake: LakeId | undefined,
  region: AwsRegion,
) => ReturnType<typeof fromTemporaryCredentials>

type Tag = Readonly<{ Key: string; Value: string }>

/** The session tags of an asker; STS refuses a key twice, so a team listed twice is one tag. */
function sessionTagsOf(tags: ReaderTags): readonly Tag[] {
  const who = [
    { Key: TAG_COMPANY, Value: tags.companyId },
    { Key: TAG_READER, Value: tags.personId },
  ]
  if (tags.as.kind === 'MANAGER') return [...who, { Key: TAG_MANAGERS, Value: '1' }]
  const teams = [...new Set(tags.as.teams)].map((team) => ({
    Key: `${TAG_GROUP_PREFIX}${team}`,
    Value: '1',
  }))
  return [...who, ...teams]
}

/**
 * What one session is cached under: the lake and the whole tag set, in a fixed order, so a change
 * of role or of team is another session at the next read (criterion 19).
 */
function readerKey(at: Readonly<{ lake: string }>, tags: ReaderTags): string {
  const set = sessionTagsOf(tags)
    .map(({ Key, Value }) => `${Key}=${Value}`)
    .toSorted()
  return JSON.stringify([at.lake, set])
}

/** A reader to read as, or why there is none: more teams than STS takes, or STS out or refusing. */
export type Reader =
  | Readonly<{ kind: 'READER'; athena: AthenaClient }>
  | Readonly<{ kind: 'TOO_MANY_GROUPS' }>
  | Readonly<{ kind: 'UNREACHABLE' }>

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown'
}

/**
 * The reader role trusts only the Hub's role in a session that carries this company, and takes the
 * asker's tags: so the chain starts from that session, as the granter's does. The client resolves
 * its credentials at the first call and again when they near their end; a reader that cannot be
 * entered is answered here, before any query, and prints the error's name and never a tag.
 */
export function readersOf(of: {
  hubCredentials: HubCredentials
  endpoint: { endpoint?: string }
  requestHandler: NodeHttpHandler
  log: FailureLog
  kept?: number
}): (at: ReaderWhere, tags: ReaderTags) => Promise<Reader> {
  const readers = new Map<string, AthenaClient>()
  const kept = of.kept ?? READERS_KEPT
  function clientOf(at: ReaderWhere, tags: ReaderTags): AthenaClient {
    const { region } = at
    const credentials = fromTemporaryCredentials({
      params: {
        RoleArn: readerRoleArn(at.account, at.lake),
        RoleSessionName: `hub-${at.company}`,
        Tags: [...sessionTagsOf(tags)],
        DurationSeconds: SESSION_SECONDS,
      },
      masterCredentials: of.hubCredentials(at.company, at.lake, region),
      clientConfig: { region, requestHandler: of.requestHandler, ...of.endpoint },
    })
    const athena = new AthenaClient({
      ...{ region, requestHandler: of.requestHandler, ...of.endpoint },
      credentials,
    })
    return athena
  }
  function evict(): void {
    const [oldest] = readers.keys()
    if (readers.size <= kept || oldest === undefined) return
    // Not `destroy()`: every reader shares one handler, so it would cut the sockets of the reads
    // other askers have in flight. The evicted client holds no socket of its own.
    readers.delete(oldest)
  }
  return async function readerOf(at, tags) {
    const teams = tags.as.kind === 'MEMBER' ? new Set(tags.as.teams).size : 0
    if (teams > MAX_TEAMS) {
      of.log.error(
        { companyId: tags.companyId, personId: tags.personId, teams, limit: MAX_TEAMS },
        'LAKE_READER_TOO_MANY_GROUPS',
      )
      return { kind: 'TOO_MANY_GROUPS' }
    }
    const key = readerKey(at, tags)
    const known = readers.get(key)
    if (known !== undefined) readers.delete(key)
    const athena = known ?? clientOf(at, tags)
    readers.set(key, athena)
    evict()
    try {
      await athena.config.credentials()
      return { kind: 'READER', athena }
    } catch (error) {
      of.log.error({ lake: at.lake, code: errorName(error) }, 'LAKE_READER_FAILED')
      return { kind: 'UNREACHABLE' }
    }
  }
}
