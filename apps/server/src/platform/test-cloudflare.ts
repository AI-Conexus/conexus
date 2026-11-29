import { randomBytes } from 'node:crypto'
import type { CloudflareAnswer, CloudflareApps, WorkerUpload } from './cloudflare.ts'
import { CloudflareApiUrl } from './config.ts'
import { AppLoginKey, CloudflareAppsToken, CloudflareName } from './config-apps.ts'
import { ToolsOrigin } from './config-tools.ts'
import { Secret } from './secret.ts'

// Nothing listens on the discard port, so a Hub that reaches Cloudflare without a double fails loudly.
export const NO_CLOUDFLARE_SERVER = 'http://127.0.0.1:9/client/v4'
export const TEST_ACCOUNT = 'a'.repeat(32)
export const TEST_NAMESPACE = 'conexus-apps-test'
// Nothing listens on the discard port: a Hub that calls the tools' host without a double fails loudly.
const NO_TOOLS_ORIGIN = 'http://127.0.0.1:9'

/** One app login key for every test Hub, so an app login's derived password is the same in every test. */
export const TEST_APP_LOGIN_KEY = 'a1'.repeat(32)

/** The apps' part of a test configuration; the token is fresh for each call. */
export function testAppsConfig(apiUrl = NO_CLOUDFLARE_SERVER) {
  return {
    appLoginKey: AppLoginKey.parse(TEST_APP_LOGIN_KEY),
    cloudflareApiUrl: CloudflareApiUrl.parse(apiUrl),
    cloudflareAccountId: CloudflareName.parse(TEST_ACCOUNT),
    appsNamespace: CloudflareName.parse(TEST_NAMESPACE),
    cloudflareAppsToken: CloudflareAppsToken.parse(randomBytes(16).toString('hex')),
    toolsOrigin: ToolsOrigin.parse(NO_TOOLS_ORIGIN),
    toolsAccess: {
      clientId: new Secret('ToolsAccessClientId', `${randomBytes(16).toString('hex')}.access`),
      clientSecret: new Secret('ToolsAccessClientSecret', randomBytes(32).toString('hex')),
    },
  }
}

/** The saved tools' variables of a served Hub, each half of the token in a file `keyFile` writes. */
export function toolsEnvironment(keyFile: (name: string, value: string) => string) {
  return {
    HUB_TOOLS_ORIGIN: NO_TOOLS_ORIGIN,
    HUB_TOOLS_ACCESS_CLIENT_ID_FILE: keyFile('hub_tools_access_client_id', 'id.access'),
    HUB_TOOLS_ACCESS_CLIENT_SECRET_FILE: keyFile('hub_tools_access_client_secret', 'secret'),
  }
}

/** The tools' host at a test's double on this machine. */
export function toolsAt(origin: string): ToolsOrigin {
  return ToolsOrigin.parse(origin)
}

type Call = 'upload' | 'remove' | 'exists'
type Scripted = 'REFUSED' | 'NO_ANSWER' | 'NOT_STARTING'

function newHold() {
  return {
    arrived: Promise.withResolvers<void>(),
    released: Promise.withResolvers<void>(),
    ended: Promise.withResolvers<'ABORTED' | 'RELEASED'>(),
  }
}
type Hold = ReturnType<typeof newHold>

/**
 * A held call waits until released or until its caller's signal ends the wait; true when the
 * signal did.
 */
async function waitedOn(held: Hold, signal?: AbortSignal): Promise<boolean> {
  held.arrived.resolve()
  const aborted = new Promise<void>((resolve) => signal?.addEventListener('abort', () => resolve()))
  await Promise.race([held.released.promise, aborted])
  held.ended.resolve(signal?.aborted ? 'ABORTED' : 'RELEASED')
  return signal?.aborted === true
}

/** What a test holds of a held call: when it waits, how to release it, how its wait ended. */
function handleOf(held: Hold) {
  return {
    arrived: held.arrived.promise,
    release: () => held.released.resolve(),
    ended: held.ended.promise,
  }
}

/**
 * A namespace of memory (T14) that answers like the adapter: the Workers it holds by name, each
 * call recorded, and the next answers scripted.
 */
export function fakeCloudflare() {
  const workers = new Map<string, WorkerUpload>()
  const calls: { call: Call; worker: string }[] = []
  const scripts: Record<Call, Scripted[]> = { upload: [], remove: [], exists: [] }
  const holds: Record<'upload' | 'remove', Hold[]> = { upload: [], remove: [] }

  function scripted<T>(
    call: Call,
    worker: string,
  ): CloudflareAnswer<T> | 'NOT_STARTING' | undefined {
    calls.push({ call, worker })
    const next = scripts[call].shift()
    if (next === undefined || next === 'NOT_STARTING') return next
    return { kind: next }
  }
  function holding(call: 'upload' | 'remove') {
    const held = newHold()
    holds[call].push(held)
    return handleOf(held)
  }

  const cloudflare: CloudflareApps = {
    async upload(input, signal) {
      const held = holds.upload.shift()
      if (held !== undefined && (await waitedOn(held, signal))) return { kind: 'NO_ANSWER' }
      const next = scripted<never>('upload', input.worker)
      if (next === 'NOT_STARTING') return { kind: 'DONE', value: 'NOT_STARTING' }
      if (next !== undefined) return next
      workers.set(input.worker, input)
      return { kind: 'DONE', value: 'UPLOADED' }
    },
    async remove(worker, signal) {
      const held = holds.remove.shift()
      if (held !== undefined && (await waitedOn(held, signal))) return { kind: 'NO_ANSWER' }
      const next = scripted<never>('remove', worker)
      if (next !== undefined && next !== 'NOT_STARTING') return next
      workers.delete(worker)
      return { kind: 'DONE', value: 'REMOVED' }
    },
    async exists(worker) {
      const next = scripted<never>('exists', worker)
      if (next !== undefined && next !== 'NOT_STARTING') return next
      return { kind: 'DONE', value: workers.has(worker) }
    },
  }

  return {
    cloudflare,
    calls,
    /** The Workers the namespace holds now, by name. */
    workers: () => [...workers.keys()].sort(),
    upload: (worker: string) => workers.get(worker),
    /** Keeps the next upload until released or until its caller's signal ends the wait. */
    holdUpload: () => holding('upload'),
    /** Keeps the next removal until released or until its caller's signal ends the wait. */
    holdRemove: () => holding('remove'),
    /** The next call of this kind answers so. */
    script(call: Call, answer: Scripted) {
      scripts[call].push(answer)
    },
  }
}
