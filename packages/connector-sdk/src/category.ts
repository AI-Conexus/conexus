import { DeclarationRefused } from './refused.ts'
import type { LocalizedText } from './text.ts'

/**
 * The types a connector or a database source declares, one each: this list is their one owner. A new
 * type enters with the first connector that needs it; there is no "other".
 */
export const CONNECTOR_CATEGORIES = {
  erp: { 'pt-BR': 'ERP', en: 'ERP' },
  crm: { 'pt-BR': 'CRM', en: 'CRM' },
  'online-sales': { 'pt-BR': 'Vendas online', en: 'Online sales' },
  productivity: { 'pt-BR': 'Produtividade', en: 'Productivity' },
  files: { 'pt-BR': 'Arquivos', en: 'Files' },
  marketing: { 'pt-BR': 'Marketing', en: 'Marketing' },
  database: { 'pt-BR': 'Banco de dados', en: 'Database' },
} as const satisfies Record<string, LocalizedText>
export type ConnectorCategory = keyof typeof CONNECTOR_CATEGORIES

/** Throws naming the connector when its type is none of `CONNECTOR_CATEGORIES`. */
export function assertCategory(owner: string, category: unknown): void {
  if (typeof category === 'string' && Object.hasOwn(CONNECTOR_CATEGORIES, category)) return
  throw new DeclarationRefused(`Unknown category in ${owner}: ${JSON.stringify(category)}`)
}
