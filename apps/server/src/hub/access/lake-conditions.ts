import type { CompanyId, GrantTo } from '@conexus/hub-api'
import { TAG_COMPANY, TAG_GROUP_PREFIX, TAG_MANAGERS, TAG_READER } from '../../platform/aws.ts'

/** Who a grant lets read: the readers' marks, and the owners' and administrators' whole lake. */
export type LakeReader = GrantTo | Readonly<{ kind: 'MANAGERS' }>

const TAGS = 'context.iam.principalTags'
/** What a session tag's value may hold (STS), and so all an expression ever quotes. */
const TAG_VALUE = /^[\p{L}\p{N}_.:/=+\-@]+$/u

function quoted(value: string): string {
  if (!TAG_VALUE.test(value)) throw new RangeError('not a session tag value')
  return `"${value}"`
}

function has(key: string): string {
  return `${TAGS}.hasTag(${quoted(key)})`
}

function is(key: string, value: string): string {
  return `${has(key)} && ${TAGS}.getTag(${quoted(key)}) == ${quoted(value)}`
}

/** The one writer of the Lake Formation condition; the company clause first (U1's expressions). */
export function conditionOf(companyId: CompanyId, reader: LakeReader): string {
  const company = is(TAG_COMPANY, companyId)
  switch (reader.kind) {
    case 'COMPANY':
      return company
    case 'TEAM':
      return `${company} && ${has(`${TAG_GROUP_PREFIX}${reader.teamId}`)}`
    case 'PERSON':
      return `${company} && ${is(TAG_READER, reader.personId)}`
    case 'MANAGERS':
      return `${company} && ${has(TAG_MANAGERS)}`
    default:
      return reader satisfies never
  }
}

/**
 * Whether `mark` is exactly a condition `conditionOf` writes for a reader of one table: the
 * company's clause alone, or followed by ` && ` and one team tag or one person's tag. The
 * managers' condition stands on the areas and is never a table's mark.
 */
export function isReadersMark(companyId: CompanyId, mark: string): boolean {
  const company = conditionOf(companyId, { kind: 'COMPANY' })
  if (mark === company) return true
  if (!mark.startsWith(`${company} && `)) return false
  const rest = mark.slice(company.length + 4)
  function shaped(open: string, close: string): boolean {
    return (
      rest.startsWith(open) &&
      rest.endsWith(close) &&
      TAG_VALUE.test(rest.slice(open.length, rest.length - close.length))
    )
  }
  return (
    shaped(`${TAGS}.hasTag("${TAG_GROUP_PREFIX}`, '")') ||
    shaped(`${has(TAG_READER)} && ${TAGS}.getTag("${TAG_READER}") == "`, '"')
  )
}
