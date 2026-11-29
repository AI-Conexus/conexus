/**
 * The name a test app answers to, in one place: its Worker in the apps' namespace, and its host
 * `<app>-teste.<domain>`. The Builder's `publish` and the test door both read it, so an app id
 * that is not a plain label (a slash, a dot) names no Worker and no host.
 */
const APP_ID = /^[a-z0-9][a-z0-9-]{0,56}$/
const HOST_SUFFIX = '-teste'

export type TestApp = Readonly<{ worker: string; label: string }>

export function testAppOf(appId: string): TestApp | undefined {
  if (!APP_ID.test(appId)) return undefined
  return { worker: `teste-${appId}`, label: `${appId}${HOST_SUFFIX}` }
}

/** The test app a request's host names: exactly `<app>-teste.<domain>`, one label deep. */
export function testAppOfHost(hostname: string, domain: string): TestApp | undefined {
  const tail = `.${domain}`
  if (!hostname.endsWith(tail)) return undefined
  const label = hostname.slice(0, -tail.length)
  if (!label.endsWith(HOST_SUFFIX)) return undefined
  return testAppOf(label.slice(0, -HOST_SUFFIX.length))
}
