import type { FailureCode } from '@conexus/hub-api'
import { CAPACITY, PASSWORD_LENGTH } from '@conexus/hub-api'
import type { authClient } from './auth-client.ts'
import { failureAction, failurePhrase } from './failure-sentence.ts'
import { i18n } from './i18n.ts'

type AuthCode = keyof typeof authClient.$ERROR_CODES
/** What a person reads: the sentence and what to do. */
export type Sentence = { readonly phrase: string; readonly action: string }

type Values = Record<string, number>
type Acted =
  | 'INVALID_EMAIL_OR_PASSWORD'
  | 'INVALID_TOKEN'
  | 'PASSWORD_COMPROMISED'
  | 'PASSWORD_TOO_SHORT'
  | 'PASSWORD_TOO_LONG'
  | 'INVITATION_CLOSED'
  | 'INVITATION_NOT_FOUND'
  | 'INVITATION_PASSWORD_EXISTS'
  | 'INVITATION_LIMIT_REACHED'
  | 'ORGANIZATION_MEMBERSHIP_LIMIT_REACHED'
  | 'YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER'
  | 'YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER'
  | 'MEMBER_NOT_FOUND'
  | 'PERSON_REMOVAL_PENDING'
  | 'YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_TEAMS'
  | 'TEAM_NOT_FOUND'
  | 'YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_TEAM'
  | 'USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION'
  | 'ROLE_LIST_REFUSED'
  | 'TOO_MANY'
  | 'RECOVERY_TOO_MANY'
type Unacted =
  | 'USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION'
  | 'YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE'
  | 'YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER'
  | 'YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER'

/** A sentence read from the catalog each time, so it follows the language shown. */
function row(name: Acted, values?: Values): Sentence {
  return {
    get phrase() {
      return i18n.t(`auth.${name}.phrase`, values ?? {})
    },
    get action() {
      return i18n.t(`auth.${name}.action`)
    },
  }
}

function phraseOnly(name: Unacted): Sentence {
  return {
    get phrase() {
      return i18n.t(`auth.${name}.phrase`)
    },
    action: '',
  }
}

function failureSentence(code: FailureCode): Sentence {
  return {
    get phrase() {
      return failurePhrase(code)
    },
    get action() {
      return failureAction(code)
    },
  }
}

/** What a person reads for each refusal the library names by `error.code`; a code not here reads as the generic failure. */
export const AUTH_FAILURES = {
  INVALID_EMAIL_OR_PASSWORD: row('INVALID_EMAIL_OR_PASSWORD'),
  INVALID_TOKEN: row('INVALID_TOKEN'),
  PASSWORD_COMPROMISED: row('PASSWORD_COMPROMISED'),
  PASSWORD_TOO_SHORT: row('PASSWORD_TOO_SHORT', { min: PASSWORD_LENGTH.min }),
  PASSWORD_TOO_LONG: row('PASSWORD_TOO_LONG', { max: PASSWORD_LENGTH.max }),
  INVITATION_CLOSED: row('INVITATION_CLOSED'),
  INVITATION_NOT_FOUND: row('INVITATION_NOT_FOUND'),
  INVITATION_PASSWORD_EXISTS: row('INVITATION_PASSWORD_EXISTS'),
  USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION: phraseOnly(
    'USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION',
  ),
  YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE: phraseOnly(
    'YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE',
  ),
  INVITATION_LIMIT_REACHED: row('INVITATION_LIMIT_REACHED', { total: CAPACITY.openInvitations }),
  ORGANIZATION_MEMBERSHIP_LIMIT_REACHED: row('ORGANIZATION_MEMBERSHIP_LIMIT_REACHED', {
    total: CAPACITY.members,
  }),
  YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER: phraseOnly(
    'YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER',
  ),
  YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER: phraseOnly(
    'YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER',
  ),
  YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER: row(
    'YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER',
  ),
  YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER: row(
    'YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER',
  ),
  MEMBER_NOT_FOUND: row('MEMBER_NOT_FOUND'),
  PERSON_REMOVAL_PENDING: row('PERSON_REMOVAL_PENDING'),
  YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_TEAMS: row(
    'YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_TEAMS',
    { total: CAPACITY.teams },
  ),
  TEAM_NOT_FOUND: row('TEAM_NOT_FOUND'),
  // The library keeps the group a person arrived through as their session's, and refuses its delete.
  YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_TEAM: row('YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_TEAM'),
  USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION: row('USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION'),
  ROLE_LIST_REFUSED: row('ROLE_LIST_REFUSED'),
} as const satisfies Partial<Record<AuthCode, Sentence>>

/**
 * The library's rate limit answers 429 with no code, so the status says it, and the screen that
 * asked says which sentence: sign-in reads its own, the recovery request its own.
 */
export const TOO_MANY: Sentence = row('TOO_MANY')
export const SIGN_IN_TOO_MANY: Sentence = failureSentence('SIGN_IN_ATTEMPTS_EXCEEDED')
export const INVITE_TOO_MANY: Sentence = failureSentence('INVITATIONS_EXCEEDED')
export const RECOVERY_TOO_MANY: Sentence = row('RECOVERY_TOO_MANY')

const ROWS: Readonly<Record<string, Sentence>> = AUTH_FAILURES

export function authTextOf(code: string | undefined): Sentence | undefined {
  return code !== undefined && Object.hasOwn(ROWS, code) ? ROWS[code] : undefined
}
