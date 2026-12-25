import type { CompanyId, ConnectorEntry } from '@conexus/hub-api'
import { useSuspenseQuery } from '@tanstack/react-query'
import { PlusIcon } from 'lucide-react'
import type { ComponentProps } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { List, Row } from '../../../components/list.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { textOf } from '../../../platform/i18n.ts'
import { connectionsQuery } from '../api/queries.ts'
import { DatabaseLinkDialog } from './database-link.tsx'
import { LinkDialog } from './link-dialog.tsx'
import { LinkWindow } from './link-window.tsx'
import { ConnectorLogo } from './logo.tsx'

function ConnectorHead(props: {
  entry: ConnectorEntry
  detail: string
  action: { ariaLabel: string; onLink: () => void } | null
}) {
  const { t } = useTranslation('connectors')
  const { entry } = props
  return (
    <div className="flex items-center gap-md px-sm py-md">
      <ConnectorLogo entry={entry} />
      <div className="flex min-w-0 flex-1 flex-col gap-xs">
        <span className="flex flex-wrap items-center gap-x-sm gap-y-xs">
          <span className="font-medium">{entry.name}</span>
          <Badge>{textOf(entry.category.label)}</Badge>
        </span>
        <span className="text-text-2">{props.detail}</span>
      </div>
      {props.action && (
        <Button size="sm" aria-label={props.action.ariaLabel} onClick={props.action.onLink}>
          <PlusIcon aria-hidden="true" />
          {t('link')}
        </Button>
      )}
    </div>
  )
}

/** The window that links `entry`: a dialog for an OAuth code flow, a link window for the rest. */
function Linking(props: ComponentProps<typeof LinkDialog>) {
  if (props.entry.database !== null) return <DatabaseLinkDialog {...props} />
  return props.entry.auth === 'oauth2_code' ? <LinkDialog {...props} /> : <LinkWindow {...props} />
}

/**
 * The "Conectores" view of Fontes: every system the company can link, with the one action that
 * links it. An owner or an administrator links; a member reads and is told who can (web W34,
 * design V29), the Hub's `mayManage`.
 */
export function ConnectorsCatalog({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('connectors')
  const { connectors, connections, mayManage } = useSuspenseQuery(connectionsQuery(companyId)).data
  const [linking, setLinking] = useState<ConnectorEntry>()
  return (
    <div className="flex flex-col gap-md">
      {!mayManage && <p className="text-text-2">{t('integrations.memberOnly')}</p>}
      <List>
        {connectors.map((entry) => (
          <Row key={entry.id}>
            <ConnectorHead
              entry={entry}
              detail={textOf(entry.summary)}
              action={
                mayManage
                  ? {
                      ariaLabel: t('link.system', { name: entry.name }),
                      onLink: () => setLinking(entry),
                    }
                  : null
              }
            />
          </Row>
        ))}
      </List>
      {linking && (
        <Linking
          companyId={companyId}
          entry={linking}
          connections={connections}
          onClose={() => setLinking(undefined)}
        />
      )}
    </div>
  )
}
