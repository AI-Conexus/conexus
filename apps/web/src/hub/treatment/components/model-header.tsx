import type { CompanyId, TreatedTable, TreatmentModel, TreatmentModelId } from '@conexus/hub-api'
import { getRouteApi, Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AccessLink } from '../../../components/access-link.tsx'
import type { PageHeaderProps } from '../../../components/page-header.tsx'
import { SqlName } from '../../../components/sql-name.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { sqlNameOf } from '../../../platform/lake-folders.ts'
import { useTreatedTables } from '../api/queries.ts'
import { isBad, noteOf } from '../utils/quality-sentences.ts'
import { Approve } from './approve.tsx'
import { MoveButton, WhoMoves } from './move-table.tsx'

const route = getRouteApi('/_app/$company/data/treatments/$name')

type Model = Extract<TreatedTable, { layer: 'gold' }>

/** The header's line for a table that is held, swapped with warnings or failed to swap. */
function Note(props: { companyId: CompanyId; table: TreatedTable }) {
  const tables = useTreatedTables(props.companyId).data?.tables ?? []
  const note = noteOf(props.table, tables)
  if (note === null) return null
  return <p className={isBad(props.table) ? 'text-danger-text' : 'text-text-2'}>{note}</p>
}

/** The header of a treatment's page: its SQL name with copy as the title, and its actions. */
export function useModelHeader(props: {
  companyId: CompanyId
  modelId: TreatmentModelId
  data: TreatmentModel
  entry: Model | undefined
  /** The Propor mudança button, `false` for who may not propose. */
  propose: ReactNode
  /** Whether the person gives access to data, for "Acessos" and the sentence of who may move. */
  grants: boolean
}): PageHeaderProps {
  const { companyId, modelId, data, entry, propose } = props
  const { t } = useTranslation('treatment')
  const navigate = route.useNavigate()
  const { proposal } = data
  const tables = useTreatedTables(companyId).data?.tables ?? []
  const note = entry === undefined ? null : noteOf(entry, tables)
  // A description, even an empty one, puts the actions at the top of the header instead of on the title's line.
  const told = data.description !== '' || note !== null || !props.grants
  return {
    title: <SqlName name={sqlNameOf('gold', data.name)} />,
    description: told && (
      <>
        {data.description !== '' && <p className="break-words text-text-2">{data.description}</p>}
        {entry !== undefined && <Note companyId={companyId} table={entry} />}
        <WhoMoves />
      </>
    ),
    actions: (
      <>
        <Link
          from="/$company"
          to="/$company/data/$layer/$table"
          params={{ layer: 'gold', table: data.name }}
          className={buttonVariants()}
        >
          {t('page.openTable')}
        </Link>
        {propose}
        <AccessLink may={props.grants} layer="gold" table={data.name} />
        <MoveButton
          companyId={companyId}
          layer="gold"
          table={data.name}
          onMoved={(name) => void navigate({ params: { name }, replace: true })}
        />
        {proposal !== null && (
          <Approve companyId={companyId} modelId={modelId} name={data.name} proposal={proposal} />
        )}
      </>
    ),
  }
}
