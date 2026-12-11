import type { TreatedTable } from '@conexus/hub-api'
import { ColumnsTable } from '../../../components/columns-table.tsx'
import { textOf } from '../../../platform/i18n.ts'
import { COLUMN_COLUMNS, COLUMNS_LABEL } from '../text.ts'

export type Treated = Extract<TreatedTable, { layer: 'silver' }>

/** The Colunas tab: the name, the type in the treated table and the copied column's description; under 768 px the type and description go under the name. */
export function Columns({ table }: { table: Treated }) {
  const columns = table.columns.map(({ name, type, description }) => ({
    name,
    type: type && textOf(type),
    description: description && textOf(description),
  }))
  return <ColumnsTable label={COLUMNS_LABEL} heads={COLUMN_COLUMNS} columns={columns} />
}
