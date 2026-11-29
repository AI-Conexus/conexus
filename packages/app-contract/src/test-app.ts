/**
 * The name a test app answers to, in one place: its Worker in the apps' namespace, and its host
 * `<app>--teste.<domain>`. The mark follows the Prévia's (`--previa`): a production label is
 * `<name>--<nickname>` and `teste` is a reserved nickname, so no company's host can be a test host.
 * The Builder's `publish` and the test door both read this, so an app id that is not a plain label
 * (a slash, a dot, a double hyphen) names no Worker and no host.
 */
const APP_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/
const APP_ID_MAX_LENGTH = 56
const HOST_SUFFIX = '--teste'

export type TestApp = Readonly<{ worker: string; label: string }>

export function testAppOf(appId: string): TestApp | undefined {
  if (appId.length > APP_ID_MAX_LENGTH || !APP_ID.test(appId)) return undefined
  return { worker: `teste-${appId}`, label: `${appId}${HOST_SUFFIX}` }
}

/** The test app a request's host names: exactly `<app>--teste.<domain>`, one label deep. */
export function testAppOfHost(hostname: string, domain: string): TestApp | undefined {
  const tail = `.${domain}`
  if (!hostname.endsWith(tail)) return undefined
  const label = hostname.slice(0, -tail.length)
  if (!label.endsWith(HOST_SUFFIX)) return undefined
  return testAppOf(label.slice(0, -HOST_SUFFIX.length))
}
