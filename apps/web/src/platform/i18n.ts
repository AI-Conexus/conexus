import type { LocalizedText } from '@conexus/hub-api'
import type { i18n as I18nInstance } from 'i18next'
import { createInstance } from 'i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { initReactI18next } from 'react-i18next'
import { resources } from '../locales/resources.ts'

export const LANGUAGES = ['pt-BR', 'en'] as const
export type Language = (typeof LANGUAGES)[number]
export const FALLBACK: Language = 'pt-BR'

declare module 'i18next' {
  // biome-ignore lint/style/useConsistentTypeDefinitions: the library merges its options by interface.
  interface CustomTypeOptions {
    defaultNS: 'common'
    resources: (typeof resources)['en']
  }
}

/** The one instance of the web, which holds the language shown. */
export const i18n: I18nInstance = createInstance()

i18n.on('languageChanged', (language) => {
  if (typeof document !== 'undefined') document.documentElement.lang = language
})

// Node has a `navigator` of its own, which says the machine's language: only a page has a reader.
if (typeof document !== 'undefined') i18n.use(LanguageDetector)

void i18n.use(initReactI18next).init({
  resources,
  ...(typeof document === 'undefined' ? { lng: FALLBACK } : {}),
  supportedLngs: LANGUAGES,
  fallbackLng: { pt: ['pt-BR'], default: [FALLBACK] },
  defaultNS: 'common',
  keySeparator: false,
  interpolation: { escapeValue: false },
  detection: { order: ['navigator'], caches: [] },
  initAsync: false,
})

/** A text a server declaration carries in both languages, shown in the language of the screen. */
export function textOf(text: LocalizedText): string {
  return text[i18n.language === 'en' ? 'en' : FALLBACK]
}
