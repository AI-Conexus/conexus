// What a Google refusal may say in a recording. A refusal's envelope is kept word for word, because
// the connector reads its reason and message, so the only protection is a closed vocabulary: every
// word of two letters or more must be one Google writes in its errors, or the swap stops and nothing
// is saved (security S40). A person's name, a company or a number is no word of that list; a long
// number is masked before (`refusalText`). Add a word here only after reading it in the raw file.
import { stringsOf } from './record-google-swap-kit.ts'

const WORDS = [
  ...['concurrent', 'default', 'higher', 'cloud', 'docs', 'quotas', 'increase'],
  ...['error', 'errors', 'invalid', 'credentials', 'request', 'requests', 'had', 'insufficient'],
  ...['authentication', 'scopes', 'scope', 'requested', 'entity', 'was', 'not', 'found', 'rate'],
  ...['limit', 'limits', 'exceeded', 'user', 'retry', 'after', 'project', 'has', 'been', 'used'],
  ...['before', 'or', 'it', 'is', 'disabled', 'enable', 'by', 'visiting', 'then', 'retrying', 'if'],
  ...['you', 'just', 'this', 'action', 'wait', 'few', 'minutes', 'try', 'again', 'api', 'gmail'],
  ...['google', 'access', 'denied', 'permission', 'forbidden', 'bad', 'unauthorized', 'daily'],
  ...['quota', 'usage', 'per', 'second', 'too', 'many', 'backend', 'internal', 'server', 'service'],
  ...['unavailable', 'precondition', 'check', 'failed', 'mail', 'enabled', 'for', 'the', 'account'],
  ...['domain', 'policy', 'resource', 'message', 'thread', 'label', 'history', 'id', 'value'],
  ...['malformed', 'auth', 'code', 'client', 'secret', 'grant', 'expired', 'revoked', 'token'],
  ...['refresh', 'redirect', 'uri', 'mismatch', 'unsupported', 'type', 'missing', 'required'],
  ...['parameter', 'format', 'global', 'status', 'reason', 'location', 'header', 'authorization'],
  ...['query', 'unauthenticated', 'exhausted', 'argument', 'lacks', 'to', 'of', 'in', 'on', 'an'],
  ...['as', 'be', 'at', 'no', 'do', 'so', 'we', 'are', 'can', 'and', 'with', 'from', 'that', 'its'],
  ...[
    'refused',
    'permissions',
    'bearer',
    'authenticated',
    'oauth',
    'credential',
    'authorized',
    'current',
    'start',
    'out',
  ],
  ...['date', 'range', 'too', 'old', 'longer', 'available', 'sync', 'full', 'cursor', 'page'],
  ...['size', 'max', 'results', 'greater', 'than', 'less', 'only', 'one', 'must', 'be', 'set'],
  ...[
    'updated',
    'min',
    'long',
    'ago',
    'connection',
    'timeout',
    'deadline',
    'unknown',
    'failure',
    'aborted',
    'cancelled',
    'bad',
  ],
  ...['mailbox', 'inbox', 'attachment', 'draft', 'invalidgrant', 'wrong', 'secrets', 'keys', 'key'],
  ...['expected', 'oauth', 'login', 'cookie', 'other', 'valid', 'credential', 'see', 'https'],
  ...[
    'developers',
    'identity',
    'sign',
    'web',
    'devconsole',
    'requested',
    'minimum',
    'modification',
  ],
  ...['time', 'lies', 'far', 'past', 'calendar', 'json', 'events', 'list', 'method', 'provided'],
  ...[
    'insufficient',
    'details',
    'info',
    'rpc',
    'metadata',
    'googleapis',
    'com',
    'metric',
    'queries',
  ],
  ...['minute', 'consumer', 'number', 'quota', 'exceeded', 'projects', 'description', 'malformed'],
  ...[
    'bad',
    'since',
    'token',
    'scopes',
    'unauthenticated',
    'permission',
    'denied',
    'help',
    'links',
  ],
]
const KNOWN = new Set([...WORDS, 'total', 'cost', 'units', 'caribou', 'proto', 'messages'])

/** The words of a refusal's text: letters and digits apart, `camelCase` and `snake_case` split. */
function lettersOf(text: string): string[] {
  return (text.replace(/([a-z])([A-Z])/g, '$1 $2').match(/\p{L}+/gu) ?? []).map((word) =>
    word.toLowerCase(),
  )
}

/** Throws when a refusal carries a word outside the list: nothing is saved then. */
export function assertKnownRefusal(body: unknown): void {
  const strange = stringsOf(body)
    .flatMap(lettersOf)
    .filter((word) => word.length >= 2 && !KNOWN.has(word))
  if (strange.length > 0)
    throw new Error(
      `A refusal carries ${strange.length} word(s) outside the known ones; read the raw file and add them to record-gmail-refusals.ts. Nothing is saved.`,
    )
}
