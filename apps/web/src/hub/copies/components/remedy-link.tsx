import type { CompanyNickname, Connection } from '@conexus/hub-api'
import { Link } from '@tanstack/react-router'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { remedyLabel, remedyOf, standingOf } from '../../connectors/utils/connection-standing.ts'
import { useMay } from '../utils/member.ts'

/**
 * The way to what a fallen copy asks, where its button is: a refused login is connected again on
 * the connection's page, any other failure copied again on its source's. Nothing for who does not
 * manage copies, as on Fontes.
 */
export function RemedyLink(props: { company: CompanyNickname; connection: Connection }) {
  const { company, connection } = props
  const may = useMay()
  if (!may.manageCopies) return null
  const remedy = remedyOf(standingOf(connection, null)) ?? 'COPY_AGAIN'
  return (
    <Link
      from="/$company"
      to={
        remedy === 'CONNECT_AGAIN'
          ? '/$company/integrations/$connection'
          : '/$company/data/sources/$connection'
      }
      params={{ company, connection: connection.slug ?? connection.id }}
      className={buttonVariants({ variant: 'primary' })}
    >
      {remedyLabel(remedy)}
    </Link>
  )
}
