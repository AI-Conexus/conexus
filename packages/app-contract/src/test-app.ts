/**
 * The name a test app answers to, in one place: its Worker in the apps' namespace, and its host
 * `<name>--<nickname>--teste.<domain>`. The mark follows the Prévia's (`--previa`): the app's own
 * label comes first, so two companies' apps of one name never share a host, and `teste` is a
 * reserved nickname, so no company's host can be a test host. The Builder's `publish` and the test
 * door both read this, so a label that is not the Hub's two-part address (a slash, a dot, a third
 * `--`) names no Worker and no host. The door has no database: the Worker is read from the host.
 */
const PART = /^[a-z0-9]+(-[a-z0-9]+)*$/
const SEPARATOR = '--'
const HOST_SUFFIX = '--teste'
const LABEL_MAX_LENGTH = 63

export type TestApp = Readonly<{ worker: string; label: string }>

/** The test app of a Projeto's address label, `<name>--<nickname>`, as the Hub stored it. */
export function testAppOf(appLabel: string): TestApp | undefined {
  const label = `${appLabel}${HOST_SUFFIX}`
  const parts = appLabel.split(SEPARATOR)
  if (label.length > LABEL_MAX_LENGTH || parts.length !== 2 || !parts.every((p) => PART.test(p))) {
    return undefined
  }
  return { worker: `teste-${appLabel}`, label }
}

/** The test app a request's host names: exactly `<name>--<nickname>--teste.<domain>`, one label deep. */
export function testAppOfHost(hostname: string, domain: string): TestApp | undefined {
  const tail = `.${domain}`
  if (!hostname.endsWith(tail)) return undefined
  const label = hostname.slice(0, -tail.length)
  if (!label.endsWith(HOST_SUFFIX)) return undefined
  return testAppOf(label.slice(0, -HOST_SUFFIX.length))
}
