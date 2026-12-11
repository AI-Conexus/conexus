import type { CompanyId, Connection, ConnectorEntry } from '@conexus/hub-api'
import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { ChevronRightIcon, PlusIcon } from 'lucide-react'
import { useState } from 'react'
import { List, Row, rowBody, SectionTitle } from '../../../components/list.tsx'
import { PageHeader } from '../../../components/page-header.tsx'
import { Empty } from '../../../components/states.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Separator } from '../../../components/ui/separator.tsx'
import { i18n, textOf } from '../../../platform/i18n.ts'
import { connectionsQuery } from '../api/queries.ts'
import {
  accountText,
  connectionsCount,
  linkedText,
  stateBadge,
  testedText,
} from '../utils/connection-sentences.ts'
import { LinkDialog } from './link-dialog.tsx'
import { LinkWindow } from './link-window.tsx'
import { ConnectorLogo } from './logo.tsx'

const route = getRouteApi('/_app/companies/$companyId/integrations/')

function ConnectionLink(props: {
  companyId: CompanyId
  connection: Connection
  auth: ConnectorEntry['auth']
}) {
  const { connection } = props
  const badge = stateBadge(connection, props.auth)
  const account = accountText(connection)
  return (
    <Link
      to="/companies/$companyId/integrations/$connectionId"
      params={{ companyId: props.companyId, connectionId: connection.id }}
      className={rowBody({ kind: 'link' })}
    >
      <span className="flex min-w-0 flex-col gap-xs">
        <span className="font-medium">{connection.name}</span>
        <span className="text-text-2">
          {linkedText(connection)}
          {account !== null && ` · ${account}`}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-sm">
        {badge && <Badge tone={badge.tone}>{badge.text}</Badge>}
        {connection.testedAt !== null && (
          <span className="hidden text-text-2 sm:inline">{testedText(connection.testedAt)}</span>
        )}
        <ChevronRightIcon aria-hidden="true" className="size-4 text-text-2" />
      </span>
    </Link>
  )
}

function ConnectorHead(props: {
  entry: ConnectorEntry
  detail: string
  action: { ariaLabel: string; ghost: boolean; onLink: () => void } | null
}) {
  const { entry } = props
  return (
    <div className="flex items-center gap-md px-sm py-md">
      <ConnectorLogo entry={entry} />
      <div className="flex min-w-0 flex-1 flex-col gap-xs">
        <span className="flex flex-wrap items-center gap-x-sm gap-y-xs">
          <span className="font-medium">{entry.name}</span>
          <Badge>{textOf(entry.category)}</Badge>
        </span>
        <span className="text-text-2">{props.detail}</span>
      </div>
      {props.action && (
        <Button
          size="sm"
          variant={props.action.ghost ? 'ghost' : 'default'}
          aria-label={props.action.ariaLabel}
          onClick={props.action.onLink}
        >
          <PlusIcon aria-hidden="true" />
          {i18n.t('connectors:link')}
        </Button>
      )}
    </div>
  )
}

/**
 * "Integrações": the outside systems the company linked, grouped by connector with each of its
 * connections, and the catalog it can still link from. An owner or an administrator links; a
 * member reads and is told who can (web W34, design V29), the Hub's `mayManage`.
 */
export function Integrations() {
  const { companyId } = route.useParams()
  const { connectors, connections, mayManage } = useSuspenseQuery(connectionsQuery(companyId)).data
  const [linking, setLinking] = useState<ConnectorEntry>()
  const groups = connectors
    .map((entry) => ({ entry, own: connections.filter((one) => one.connector === entry.id) }))
    .filter((group) => group.own.length > 0)

  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-xl">
      <PageHeader
        title={i18n.t('connectors:page.title')}
        description={<p className="text-text-2">{i18n.t('connectors:integrations.lead')}</p>}
      />
      {!mayManage && <p className="text-text-2">{i18n.t('connectors:integrations.memberOnly')}</p>}
      <section aria-label={i18n.t('connectors:page.linked')} className="flex flex-col gap-md">
        <SectionTitle>{i18n.t('connectors:page.linked')}</SectionTitle>
        {groups.length === 0 ? (
          <Empty>{i18n.t('connectors:integrations.none')}</Empty>
        ) : (
          <List>
            {groups.map(({ entry, own }) => (
              <Row key={entry.id}>
                <ConnectorHead
                  entry={entry}
                  detail={connectionsCount(own.length)}
                  action={
                    mayManage
                      ? {
                          ariaLabel: i18n.t('connectors:link.another', { name: entry.name }),
                          ghost: true,
                          onLink: () => setLinking(entry),
                        }
                      : null
                  }
                />
                <div className="ml-md sm:ml-14">
                  <Separator />
                  <ul>
                    {own.map((connection) => (
                      <Row key={connection.id}>
                        <ConnectionLink
                          companyId={companyId}
                          connection={connection}
                          auth={entry.auth}
                        />
                      </Row>
                    ))}
                  </ul>
                </div>
              </Row>
            ))}
          </List>
        )}
      </section>
      <section aria-label={i18n.t('connectors:page.toLink')} className="flex flex-col gap-md">
        <SectionTitle>{i18n.t('connectors:page.toLink')}</SectionTitle>
        <List>
          {connectors.map((entry) => (
            <Row key={entry.id}>
              <ConnectorHead
                entry={entry}
                detail={textOf(entry.summary)}
                action={
                  mayManage
                    ? {
                        ariaLabel: i18n.t('connectors:link.system', { name: entry.name }),
                        ghost: false,
                        onLink: () => setLinking(entry),
                      }
                    : null
                }
              />
            </Row>
          ))}
        </List>
      </section>
      {linking && linking.auth === 'oauth2_code' && (
        <LinkDialog
          companyId={companyId}
          entry={linking}
          connections={connections}
          onClose={() => setLinking(undefined)}
        />
      )}
      {linking && linking.auth !== 'oauth2_code' && (
        <LinkWindow
          companyId={companyId}
          entry={linking}
          connections={connections}
          onClose={() => setLinking(undefined)}
        />
      )}
    </div>
  )
}
