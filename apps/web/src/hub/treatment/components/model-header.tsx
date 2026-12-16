import type { CompanyId, TableRef, TreatedTable, TreatmentModel } from '@conexus/hub-api'
import { getRouteApi, Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AccessLink } from '../../../components/access-link.tsx'
import type { PageHeaderProps } from '../../../components/page-header.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { i18n } from '../../../platform/i18n.ts'
import { sqlNameOf } from '../../../platform/lake-folders.ts'
import { useTreatedTables } from '../api/queries.ts'
import { isBad, noteOf } from '../utils/quality-sentences.ts'
import { MoveButton, WhoMoves } from './move-table.tsx'
import { RunBar } from './run-bar.tsx'

const route = getRouteApi('/_app/$company/data/treatments/$name/')

type Model = Extract<TreatedTable, { layer: 'gold' }>

/** The header's line for a table that is held, swapped with warnings or failed to swap. */
function Note(props: { companyId: CompanyId; table: TreatedTable }) {
  const tables = useTreatedTables(props.companyId).data?.tables ?? []
  const note = noteOf(props.table, tables)
  if (note === null) return null
  return <p className={isBad(props.table) ? 'text-danger-text' : 'text-text-2'}>{note}</p>
}

/** "Gera negocio.venda · lê silver.notas": the table the treatment writes and the ones it reads. */
function generatesText(name: string, inputs: readonly TableRef[]): string {
  const table = sqlNameOf('gold', name)
  if (inputs.length === 0) return i18n.t('treatment:page.generates', { table })
  const reads = inputs.map((input) => sqlNameOf(input.layer, input.table)).join(', ')
  return i18n.t('treatment:page.generatesReads', { table, reads })
}

/** The header of a treatment's page: its name, what it writes and reads, and its actions. */
export function useModelHeader(props: {
  companyId: CompanyId
  data: TreatmentModel
  entry: Model | undefined
  /** The Propor mudança button, `false` for who may not propose. */
  propose: ReactNode
  /** Whether the person gives access to data, for "Acessos" and the sentence of who may move. */
  grants: boolean
  /** Whether the person starts the treatment run: Rodar agora and Parar. */
  runs: boolean
}): PageHeaderProps {
  const { companyId, data, entry, propose } = props
  const { t } = useTranslation('treatment')
  const navigate = route.useNavigate()
  const treated = useTreatedTables(companyId)
  const shown = data.active ?? data.proposal
  return {
    title: <span className="font-mono">{data.name}</span>,
    description: (
      <>
        <p className="wrap-anywhere text-text-2">{generatesText(data.name, shown?.inputs ?? [])}</p>
        {data.description !== '' && <p className="break-words text-text-2">{data.description}</p>}
        {entry !== undefined && <Note companyId={companyId} table={entry} />}
        <WhoMoves />
      </>
    ),
    actions: (
      <>
        {propose}
        {props.runs && <RunBar companyId={companyId} run={treated.data?.lastRun ?? null} />}
        <Link
          from="/$company"
          to="/$company/data/$layer/$table"
          params={{ layer: 'gold', table: data.name }}
          className={buttonVariants()}
        >
          {t('page.openTable')}
        </Link>
        <AccessLink may={props.grants} layer="gold" table={data.name} />
        <MoveButton
          companyId={companyId}
          layer="gold"
          table={data.name}
          onMoved={(name) => void navigate({ params: { name }, replace: true })}
        />
      </>
    ),
  }
}
