import { AppTableName } from '@conexus/hub-api'
import { idOrNotFound } from '../../../platform/hub.ts'

/** The `$table` of the Dados routes: a name the contract would never issue is the not-found page. */
export const tableParams = {
  parse: (raw: { table: string }) => ({ table: idOrNotFound(AppTableName, raw.table) }),
  stringify: (p: { table: AppTableName }) => p,
}
