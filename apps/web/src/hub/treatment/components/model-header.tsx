import type { CompanyId, LakeTableName, TableRef, TreatmentModel } from '@conexus/hub-api'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import type { PageHeaderProps } from '../../../components/page-header.tsx'
import { quietLink } from '../../../components/ui/button.tsx'
import { sqlNameOf } from '../../../platform/lake-folders.ts'
import { useTreatedTables } from '../api/queries.ts'
import { RunBar } from './run-bar.tsx'

/** "Gera negocio.venda · lê silver.notas": the table the treatment writes, which opens it, and the ones it reads. */
function Generates(props: { name: LakeTableName; inputs: readonly TableRef[] }) {
  const { t } = useTranslation('treatment')
  const reads = props.inputs.map((input) => sqlNameOf(input.layer, input.table)).join(', ')
  const table = (
    <Link
      from="/$company"
      to="/$company/data/$layer/$table"
      params={{ layer: 'gold', table: props.name }}
      className={`${quietLink} font-mono`}
    >
      {sqlNameOf('gold', props.name)}
    </Link>
  )
  return (
    <p className="wrap-anywhere text-text-2">
      <Trans
        t={t}
        i18nKey={reads === '' ? 'page.generates' : 'page.generatesReads'}
        values={{ reads }}
        components={{ table, code: <span className="font-mono" /> }}
      />
    </p>
  )
}

/**
 * The header of a treatment's page, as the approved capture draws it: the name, what it writes and
 * reads, and the two actions of a treatment beside them. The table's own actions (Acessos, Mover)
 * live on the table's page, which the name of the table it writes opens.
 */
export function useModelHeader(props: {
  companyId: CompanyId
  data: TreatmentModel
  /** The Propor mudança button, `false` for who may not propose. */
  propose: ReactNode
  /** Whether the person starts the treatment run: Rodar agora and Parar. */
  runs: boolean
}): PageHeaderProps {
  const { companyId, data, propose } = props
  const treated = useTreatedTables(companyId)
  const shown = data.active ?? data.proposal
  return {
    title: <span className="font-mono">{data.name}</span>,
    description: <Generates name={data.name} inputs={shown?.inputs ?? []} />,
    align: 'center',
    actions: (
      <>
        {propose}
        {props.runs && (
          <RunBar companyId={companyId} run={treated.data?.lastRun ?? null} variant="ghost" />
        )}
      </>
    ),
  }
}
