import { z } from 'zod'
import type { LocalizedText } from './text.ts'

/** What an operation does to the provider's data (founder, M1): the read door and the write funnel read it. */
export const OPERATION_CLASSES = ['read', 'write', 'destructive'] as const
export type OperationClass = (typeof OPERATION_CLASSES)[number]

/** A request the connector builds; the executor sends it to the connector's pinned origin, never elsewhere. */
export type ProviderRequest = Readonly<{
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  path: `/${string}`
  query: Readonly<Record<string, string>>
  body: unknown // JSON, or undefined
  headers?: Readonly<Record<string, string>> // fixed, public ones (a format switch); never a credential
  // A LINK read's next page: the full URL the provider returned. `toRequest` sends it as it came, to the connector's origin and under this request's route (or the `base` its paging declares) only, and ignores `query`; use `continued`.
  continuation?: string
  // The path prefix a continuation may name, set by `requestOf` from the operation's `ListPaging.LINK.base`; absent, the route of the request itself.
  continuationBase?: `/${string}`
}>

/** The exchange or the login: a request whose form body and headers carry the credential, sent by the executor alone (S36). */
export type TokenRequest = ProviderRequest &
  Readonly<{ form: URLSearchParams; headers: Readonly<Record<string, string>> }>

/** The response's headers as the executor read them: names in lower case, values with the credential's values replaced, no `set-cookie`. Read-only. */
export type ResponseHeaders = Readonly<Record<string, string>>

/**
 * What came back, already parsed as JSON by the executor; the raw text never reaches the kit.
 * `retryAfterMs` is the wait the provider asked for, in its header or in the body the connector
 * declares (`waitOf`), when it named one; `headers` are the rest of what it sent in its headers
 * (a `Link` that names the next page).
 */
export type ProviderAnswer = Readonly<{
  status: number
  body: unknown
  retryAfterMs?: number
  headers?: ResponseHeaders
}>

/**
 * Why a 2xx did not read, never a value from it: the body passed the executor's cap, or its envelope
 * is not in the shape the kit reads (each Zod issue's path, the type it expected and the type that came).
 */
export type Unread =
  | Readonly<{ kind: 'TOO_LARGE'; limitBytes: number }>
  | Readonly<{
      kind: 'SHAPE'
      issues: Readonly<{ path: string; expected: string; received: string }>[]
    }>

/** What the provider said when it refused, as it came: the status, where its code and message sit, and the body unchanged; `reason` on a 2xx that did not read. */
export type Native = Readonly<{
  status: number
  code: string | null
  message: string | null
  body: unknown
  reason?: Unread
}>

/**
 * A call that gave no rows. `TOKEN_EXPIRED`: the provider ended the token it was sent; the session renews it once and repeats a read (`session.call`), a second end is `NEEDS_REAUTH`, and a write is never repeated (`session.once`).
 * `BUSY`: the provider answered 429 and a read's one wait, when it fits the deadline, did not clear it; `waitMs` is the wait the provider asked for, null when it named none.
 */
export type Failure =
  | Readonly<{
      kind: 'REFUSED' | 'AUTH_REFUSED' | 'TOKEN_EXPIRED' | 'UNREADABLE'
      native: Native
    }>
  | Readonly<{ kind: 'BUSY'; native: Native; waitMs: number | null }>

/** An operation's outcome as data: a refusal is never an empty list (architecture §1), and carries what the provider said. `empty` marks an OK read that had nothing to look at. */
export type Answered<O> = Readonly<{ kind: 'OK'; value: O; empty?: true }> | Failure

/** Whether a status is a 2xx. */
export function isOk(status: number): boolean {
  return status >= 200 && status < 300
}

/** What a status outside 2xx means when the connector documents no exception: the key is refused, the request is, or the answer is not understood. */
export function outcomeOf(status: number): 'AUTH_REFUSED' | 'REFUSED' | 'UNREADABLE' {
  if (status === 401) return 'AUTH_REFUSED'
  if (status === 400 || status === 403 || status === 404 || status === 409 || status === 422)
    return 'REFUSED'
  return 'UNREADABLE'
}

/**
 * Whether a `REFUSED` answer is the provider withholding permission (n8n's rejected): a 403. A 400,
 * 404, 409 or 422 says the request was wrong, which proves nothing about the person's access.
 */
export function deniesAccess(native: Native): boolean {
  return native.status === 403
}

/** `outcomeOf` as a Failure: a 429 is the provider asking to wait, with the wait it named, not an answer the kit cannot read. */
export function failedBy(answer: ProviderAnswer, native: Native): Failure {
  if (answer.status === 429) return { kind: 'BUSY', native, waitMs: answer.retryAfterMs ?? null }
  return { kind: outcomeOf(answer.status), native }
}

/**
 * What the provider said, with the code and message `locate` finds in the body. A 2xx carries none
 * of its body: it is the company's data, and it may hold a success phrase (security S41).
 */
export function nativeOf(
  answer: ProviderAnswer,
  locate: (body: unknown) => Pick<Native, 'code' | 'message'>,
): Native {
  if (isOk(answer.status)) return { status: answer.status, code: null, message: null, body: null }
  return { status: answer.status, ...locate(answer.body), body: answer.body }
}

/** Where a body usually keeps its code and message, for the logins and the connectors that declare no better place. */
export function locateOf(body: unknown): Pick<Native, 'code' | 'message'> {
  const found = z
    .looseObject({
      code: z.union([z.string(), z.number()]).optional(),
      message: z.string().optional(),
    })
    .safeParse(body)
  return {
    code: found.success && found.data.code !== undefined ? String(found.data.code) : null,
    message: found.success ? (found.data.message ?? null) : null,
  }
}

/** The kind of a value, by the names Zod's issues use, so the expected and the received read alike. */
function kindOf(value: unknown): string {
  if (Array.isArray(value)) return 'array'
  return value === null ? 'null' : typeof value
}

/** The value at a path of a body: dotted text, or the segments of an issue's path; own properties only, a numeric segment indexes an array. */
export function valueAt(body: unknown, path: string | readonly PropertyKey[]): unknown {
  return (typeof path === 'string' ? path.split('.') : path).reduce<unknown>(
    (at, key) =>
      typeof at === 'object' && at !== null && Object.hasOwn(at, key)
        ? Reflect.get(at, key)
        : undefined,
    body,
  )
}

/** The Zod issues of a body that did not parse, as an Unread: the type found at each path, never what it held. */
export function shapeOf(error: z.ZodError, body: unknown): Unread {
  const issues = error.issues.slice(0, 3).map((issue) => {
    const found = valueAt(body, issue.path)
    const expected =
      issue.code === 'invalid_type'
        ? issue.expected
        : issue.code === 'invalid_value'
          ? issue.values.map(String).join(' | ')
          : issue.code
    return { path: issue.path.map(String).join('.'), expected, received: kindOf(found) }
  })
  return { kind: 'SHAPE', issues }
}

/** An instant with its offset: the date-time a source's filter takes and a timestamp cell read from an operation. */
export const Instant = z.iso.datetime({ offset: true })

/** A source that writes its offset without the colon (`+0000`, Jira) as an `Instant`: the offset gets its colon; text that is still no instant is undefined. */
export function instantText(value: string): string | undefined {
  const text = value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')
  return Instant.safeParse(text).success ? text : undefined
}

export const OperationId = z
  .string()
  .regex(/^[a-z][a-zA-Z0-9]{1,39}$/)
  .brand('OperationId')
export type OperationId = z.infer<typeof OperationId>

const Subject = z.string().regex(/^[a-z]+$/)

// One path segment, never `/`, `?` or `#`: it goes into request paths (C23, parsed in `who.answer`)
export const AccountRef = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/)
  .brand('AccountRef')
export type AccountRef = z.infer<typeof AccountRef>
export type AccountOf = Readonly<{ ref: AccountRef; label: string }>

/** The connection's account as the operation sees it: `ref` is parsed again when the Hub opens the connection, and null for an account of kind `none`. */
export type Account = Readonly<{ ref: AccountRef | null }>

/**
 * How a list read pages: by an offset, by a cursor the provider returns, by the full URL of the next
 * page the provider returns (`link` names the input that carries it, which the operation hands to
 * `continued`; `limit` sizes the first page, the link carries the size of the rest), or in one answer.
 * A LINK read's next page is on the connector's origin and at the request's own path; `base` widens
 * that to the paths under it, by whole segments (GitHub's `/repos/o/r/issues` continues at
 * `/repositories/1/issues`, so it declares `/`), and never to another origin.
 */
export type ListPaging =
  | Readonly<{ kind: 'OFFSET'; offset: string; limit: string; max: number; ceiling: number | null }>
  | Readonly<{
      kind: 'CURSOR'
      cursor: string
      limit: string
      max: number
      start: Readonly<Record<string, string | number | boolean>>
      ttlMs: number
    }>
  | Readonly<{ kind: 'LINK'; link: string; limit: string; max: number; base?: `/${string}` }>
  | Readonly<{ kind: 'NONE' }>

/**
 * What a list read declares (Airbyte's paginator and cursor field): the paging, and the input that asks
 * only the rows changed since an instant, with the row's field that shows the change.
 */
export type ListRead = Readonly<{
  paging: ListPaging
  changed: Readonly<{ input: string; field: string }> | null
  // a read with no saved point walks windows of `days` days (Airbyte's `step`), from the start date
  // or the instant `origin`; `before` is the input that takes each window's exclusive end
  window?: Readonly<{ before: string; days: number; origin: string }>
}>

export type Operation<I, O, C extends OperationClass = OperationClass> = Readonly<{
  id: OperationId
  class: C // required, no default
  subject: string // a key of the connector's `subjects`: what the skill groups it under
  idempotent: boolean
  summary: LocalizedText // one line: the skill and, later, the tool read it
  label: LocalizedText // the read's name (Pedidos / Orders), what Testar names when its check is refused
  input: z.ZodType<I>
  output: z.ZodType<O>
  // The earlier operations whose answers `probe` reads (pedidos reads empresas), so a caller
  // tells a source that never read apart from one that read nothing.
  from: readonly OperationId[]
  // The top-level keys of `input` that only whoever configures the tool sets; the model never fills them (decision 0062).
  fixed?: readonly string[]
  // The units of the connector's `callLimit` one call spends; 1 when absent
  cost?: number
  // A read that lists rows says how it pages and what it asks to read only what changed; the Builder's port tells the model, and the list conformance walks it (class `read` only).
  list?: ListRead
  // The smallest input, for the conformance and the check, from the values its `from` read
  // (pedidos needs a company code); null when there is nothing to read (impostos with no pedido).
  probe(earlier: ReadonlyMap<OperationId, unknown>): I | null
  // `at` is the instant the executor sends it; a read ignores it, a write that stamps its request (Sankhya's date and hour) reads it.
  request(input: I, account: Account, at: Date): ProviderRequest
  answer(answer: ProviderAnswer): Answered<O>
}>

/** What a write says about its provider, so the Hub asks the operation and knows nothing of the vendor (decisions 0056, 0062). */
export type WriteDeclarations<I, O> = Readonly<{
  uncertain(native: Native): boolean // the provider's answer leaves the write's end unknown (Sankhya: GTW3503)
  idOf(value: O): string | number | null // the one scalar the log may print (Sankhya: codigoPedido)
}>

export type WriteOperation<I, O> = Operation<I, O, 'write'> & WriteDeclarations<I, O>

type Definition<I, O, C extends OperationClass> = Omit<Operation<I, O, C>, 'id' | 'from'> & {
  id: string
  from?: readonly string[]
}

/** Takes `id` as a plain string and brands it (throws on a bad one), so a definition writes `id: 'pedidos'`; `from` is empty unless given. A `write` that does not declare `uncertain` and `idOf` does not compile. */
export function defineOperation<I, O>(
  operation: Definition<I, O, 'write'> & WriteDeclarations<I, O>,
): WriteOperation<I, O>
export function defineOperation<I, O, C extends Exclude<OperationClass, 'write'>>(
  operation: Definition<I, O, C>,
): Operation<I, O, C>
export function defineOperation(
  operation: Definition<unknown, unknown, OperationClass> &
    Partial<WriteDeclarations<unknown, unknown>>,
) {
  assertList(operation)
  return Object.freeze({
    ...operation,
    id: OperationId.parse(operation.id),
    subject: Subject.parse(operation.subject),
    from: Object.freeze(z.array(OperationId).parse(operation.from ?? [])),
  })
}

/** The input names a declaration points at: each must be a key of the operation's `z.object` input, and a fixed input never names one. */
export function listInputNames(list: ListRead): readonly string[] {
  const { paging, changed, window } = list
  const paged =
    paging.kind === 'OFFSET'
      ? [paging.offset, paging.limit]
      : paging.kind === 'CURSOR'
        ? [paging.cursor, paging.limit, ...Object.keys(paging.start)]
        : paging.kind === 'LINK'
          ? [paging.link, paging.limit]
          : []
  return [
    ...paged,
    ...(changed === null ? [] : [changed.input]),
    ...(window === undefined ? [] : [window.before]),
  ]
}

/** `list` is a read's, and every input name it points at is a key of the operation's `z.object` input. */
function assertList(
  operation: Pick<Definition<unknown, unknown, OperationClass>, 'id' | 'class' | 'input' | 'list'>,
): void {
  if (operation.list === undefined) return
  if (operation.class !== 'read') throw new Error(`List on ${operation.id}, which is not a read`)
  if (!(operation.input instanceof z.ZodObject))
    throw new Error(`List on ${operation.id}, whose input is not an object`)
  for (const name of listInputNames(operation.list))
    if (!(name in operation.input.shape))
      throw new Error(`List of ${operation.id} names ${name}, which its input lacks`)
  assertWindow(operation.id, operation.list)
  const { paging } = operation.list
  if (paging.kind === 'LINK' && paging.base !== undefined && !/^\/[^?#]*$/.test(paging.base))
    throw new Error(`List of ${operation.id} declares a base that is no path`)
}

/** A window starts where the read of what changed starts, so it needs `changed`; its step is whole days, and its origin an instant. */
function assertWindow(id: string, { window, changed }: ListRead): void {
  if (window === undefined) return
  if (changed === null) throw new Error(`List of ${id} walks windows, and asks nothing changed`)
  if (!Number.isSafeInteger(window.days) || window.days < 1)
    throw new Error(`List of ${id} walks windows of no whole day`)
  if (!Instant.safeParse(window.origin).success)
    throw new Error(`List of ${id} starts its windows at no instant`)
}

/** The read: the path with its query, a key left undefined is not sent; `headers` are fixed, public ones. */
export function get(
  path: `/${string}`,
  query: Readonly<Record<string, string | number | boolean | undefined>> = {},
  headers?: Readonly<Record<string, string>>,
): ProviderRequest {
  const set = Object.entries(query).flatMap(([name, value]) =>
    value === undefined ? [] : [[name, String(value)] as const],
  )
  return {
    method: 'GET',
    path,
    query: Object.fromEntries(set),
    body: undefined,
    ...(headers === undefined ? {} : { headers }),
  }
}

/** The write: a JSON body sent to the path. */
export function post(path: `/${string}`, body: unknown): ProviderRequest {
  return { method: 'POST', path, query: {}, body }
}

/** The only way a request is built from an input: the operation's own schema parses it first, so a refused input never reaches `request`. `at` is the instant of the send. */
export function requestOf<I>(
  operation: Operation<I, unknown>,
  input: unknown,
  account: Account,
  at: Date,
): ProviderRequest {
  const request = operation.request(operation.input.parse(input), account, at)
  const paging = operation.list?.paging
  const { continuationBase: _own, ...rest } = request
  return paging?.kind === 'LINK' && paging.base !== undefined
    ? { ...rest, continuationBase: paging.base }
    : rest
}
