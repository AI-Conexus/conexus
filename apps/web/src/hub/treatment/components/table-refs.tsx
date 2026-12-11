import type { CompanyId, TableRef } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { List, Row } from '../../../components/list.tsx'
import { Empty } from '../../../components/states.tsx'
import { textOf } from '../../../platform/i18n.ts'
import { copiedTablesQuery, useTreatedTables } from '../api/queries.ts'
import { refText } from '../utils/run-sentences.ts'
import type { Treated } from './treated-columns.tsx'

const LINK = 'underline-offset-2 hover:underline'

/** A table a SQL reads, as a link to its page when the Hub lists it, plain text when it does not. */
function RefLink(props: { companyId: CompanyId; to: TableRef }) {
  const { companyId } = props
  const { layer, table } = props.to
  const copied = useQuery(copiedTablesQuery(companyId))
  const treated = useTreatedTables(companyId)
  const labelled = treated.data?.tables.find(
    (one): one is Treated => one.layer === 'silver' && one.name === table,
  )
  const text = refText(props.to, labelled === undefined ? null : textOf(labelled.label))
  if (layer === 'silver') {
    return (
      <Link
        from="/$company"
        to="/$company/data/treated/$name"
        params={{ name: table }}
        className={LINK}
      >
        {text}
      </Link>
    )
  }
  if (layer === 'bronze') {
    const copy = copied.data?.find((one) => one.name === table)
    if (copy === undefined) return text
    return (
      <Link
        from="/$company"
        to="/$company/data/lake/$tableId"
        params={{ tableId: copy.id }}
        className={LINK}
      >
        {text}
      </Link>
    )
  }
  const model = treated.data?.tables.find((one) => one.layer === 'gold' && one.name === table)
  if (model?.layer !== 'gold') return text
  return (
    <Link
      from="/$company"
      to="/$company/data/business/$modelId"
      params={{ modelId: model.id }}
      className={LINK}
    >
      {text}
    </Link>
  )
}

export function Refs(props: { companyId: CompanyId; refs: readonly TableRef[]; none: string }) {
  if (props.refs.length === 0) return <Empty>{props.none}</Empty>
  return (
    <List>
      {props.refs.map((ref) => (
        <Row key={`${ref.layer}.${ref.table}`}>
          <div className="px-sm py-md font-mono text-fact">
            <RefLink companyId={props.companyId} to={ref} />
          </div>
        </Row>
      ))}
    </List>
  )
}
