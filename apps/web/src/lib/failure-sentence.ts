import type { FailureCode } from '@conexus/contracts'
import { resources } from '../locales/resources.ts'
import { i18n } from './i18n.ts'

/** A code's phrase in the language shown; a name the server did not send reads as the catalog's own. */
export function failurePhrase(code: FailureCode, person?: string, operation?: string): string {
  return i18n.t(`failures:${code}.phrase`, {
    person: person ?? i18n.t('failures:defaults.person'),
    operation: operation?.replace(/\.+$/, '') ?? i18n.t('failures:defaults.operation'),
  })
}

type ActionKey = Extract<keyof (typeof resources)['en']['failures'], `${string}.action`>

function isAction(key: string): key is ActionKey {
  return Object.hasOwn(resources.en.failures, key)
}

/** What to do after it, in the language shown; '' when the code has no action. */
export function failureAction(code: FailureCode): string {
  const key = `${code}.action`
  return isAction(key) ? i18n.t(`failures:${key}`) : ''
}
