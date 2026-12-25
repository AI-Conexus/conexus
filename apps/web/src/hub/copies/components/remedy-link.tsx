import type { CompanyNickname, Connection } from '@conexus/hub-api'
import { Link } from '@tanstack/react-router'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { remedyLabel, remedyOf, standingOf } from '../../connectors/utils/connection-standing.ts'

/** The way to what a fallen copy asks, where its button is: the connection's page in Fontes. */
export function RemedyLink(props: { company: CompanyNickname; connection: Connection }) {
  const { company, connection } = props
  const remedy = remedyOf(standingOf(connection, null)) ?? 'COPY_AGAIN'
  return (
    <Link
      from="/$company"
      to="/$company/data/sources/$connection"
      params={{ company, connection: connection.slug ?? connection.id }}
      className={buttonVariants({ variant: 'primary' })}
    >
      {remedyLabel(remedy)}
    </Link>
  )
}
