import enCommon from './en/common.json' with { type: 'json' }
import enFailures from './en/failures.json' with { type: 'json' }
import ptCommon from './pt-BR/common.json' with { type: 'json' }
import ptFailures from './pt-BR/failures.json' with { type: 'json' }

export const resources = {
  en: { common: enCommon, failures: enFailures },
  'pt-BR': { common: ptCommon, failures: ptFailures },
} as const
