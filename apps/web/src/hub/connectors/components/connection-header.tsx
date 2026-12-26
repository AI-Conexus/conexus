import type { CompanyId, Connection, ConnectorEntry, LakeRun } from '@conexus/hub-api'
import { MoreHorizontalIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../../../components/page-header.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { Button } from '../../../components/ui/button.tsx'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../components/ui/dropdown-menu.tsx'
import { textOf } from '../../../platform/i18n.ts'
import { useLakeTables } from '../api/lake-queries.ts'
import { accountText, linkedText, stateBadge } from '../utils/connection-sentences.ts'
import { standingOf, standingText } from '../utils/connection-standing.ts'
import { intervalText } from '../utils/lake-run-sentences.ts'
import { ChooseFilesButton } from './link-dialog.tsx'
import { ConnectorLogo } from './logo.tsx'

export function ConnectionActions(props: {
  busy: boolean
  companyId: CompanyId
  connection: Connection
  entry: ConnectorEntry | undefined
  label?: string
  onTest: () => void
  onUnlink: () => void
  onReconnect?: (() => void) | undefined
}) {
  const { t } = useTranslation('connectors')
  const { companyId, connection, entry } = props
  return (
    <div className="flex flex-wrap justify-end gap-sm">
      {/* A refused login already offers "Conectar de novo", which goes to the picker too. */}
      {entry && connection.state !== 'NEEDS_REAUTH' && (
        <ChooseFilesButton companyId={companyId} entry={entry} connection={connection} />
      )}
      <Button disabled={props.busy} onClick={props.onTest}>
        {props.busy ? t('connection.testing') : (props.label ?? t('connection.test'))}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon" aria-label={t('connection.more')} />}
        >
          <MoreHorizontalIcon aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {props.onReconnect && (
            <DropdownMenuItem onClick={props.onReconnect}>
              {t('database.reconnect')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem className="text-danger-text" onClick={props.onUnlink}>
            {t('connection.unlink')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export function ConnectionHeader(props: {
  entry: ConnectorEntry | undefined
  name: string
  connection: Connection
  /** Its copy's last round; a copy that failed is the state the header says. */
  lastRun: LakeRun | null | undefined
  companyId: CompanyId
  actions: React.ReactNode
}) {
  const { entry, connection } = props
  const lake = useLakeTables(props.companyId, connection.id)
  const interval = lake.data?.interval ? intervalText(lake.data.interval) : null
  const auth = entry?.auth ?? 'client_credentials'
  const standing = standingOf(connection, props.lastRun)
  const asked = standing.kind === 'REMOVING' ? null : standingText(standing, auth)
  const badge =
    asked === null ? stateBadge(connection, auth) : { text: asked, tone: 'danger' as const }
  const account = accountText(connection)
  return (
    <div className="flex items-start gap-lg">
      {entry && <ConnectorLogo entry={entry} large />}
      <PageHeader
        className="min-w-0 flex-1"
        path={
          <span className="text-text-2">
            {props.name}
            {entry && ` · ${textOf(entry.category.label)}`}
          </span>
        }
        title={connection.name}
        description={
          <span className="flex flex-wrap items-center gap-x-sm gap-y-xs">
            {/* The state with its date does not fit one line at 320 px. */}
            {badge && (
              <Badge tone={badge.tone} className="h-auto min-w-0 shrink whitespace-normal">
                {badge.text}
              </Badge>
            )}
            <span className="text-text-2">
              {interval !== null && `${interval} · `}
              {linkedText(connection)}
              {account !== null && ` · ${account}`}
            </span>
          </span>
        }
        actions={props.actions}
      />
    </div>
  )
}
