import type { CompanyId, Connection, ConnectorEntry, LakeRun } from '@conexus/hub-api'
import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { ChevronRightIcon, PlusIcon } from 'lucide-react'
import type { ComponentProps } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { List, Row, rowBody, SectionTitle } from '../../../components/list.tsx'
import { PageHeader } from '../../../components/page-header.tsx'
import { Empty } from '../../../components/states.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Separator } from '../../../components/ui/separator.tsx'
import { cn } from '../../../platform/cn.ts'
import { textOf } from '../../../platform/i18n.ts'
import { connectionsQuery } from '../api/queries.ts'
import {
  accountText,
  connectionsCount,
  linkedText,
  stateBadge,
  testedText,
} from '../utils/connection-sentences.ts'
import type { CopyFacts } from '../utils/connection-standing.ts'
import { remedyOf, standingOf, standingText } from '../utils/connection-standing.ts'
import { DatabaseLinkDialog } from './database-link.tsx'
import { LinkDialog } from './link-dialog.tsx'
import { LinkWindow } from './link-window.tsx'
import { ConnectorLogo } from './logo.tsx'
import { RemedyButton } from './remedy-button.tsx'

const route = getRouteApi('/_app/$company/integrations/')

function ConnectionLink(props: {
  companyId: CompanyId
  connection: Connection
  entry: ConnectorEntry
  lastRun: LakeRun | null | undefined
  may: { connect: boolean; copy: boolean }
}) {
  const { connection, entry } = props
  const standing = standingOf(connection, props.lastRun)
  const asked = standingText(standing, entry.auth)
  const remedy = remedyOf(standing)
  const badge =
    asked === null || standing.kind === 'REMOVING'
      ? stateBadge(connection, entry.auth)
      : { text: asked, tone: 'danger' as const }
  const account = accountText(connection)
  const may = remedy === 'CONNECT_AGAIN' ? props.may.connect : props.may.copy
  return (
    <div className="flex flex-wrap items-center gap-sm">
      <Link
        from="/$company"
        to="/$company/integrations/$connection"
        params={{ connection: connection.slug }}
        className={cn(rowBody({ kind: 'link' }), 'min-w-0 flex-1 basis-64 flex-wrap')}
      >
        <span className="flex min-w-0 flex-col gap-xs">
          <span className="font-medium">{connection.name}</span>
          <span className="text-text-2">
            {linkedText(connection)}
            {account !== null && ` · ${account}`}
          </span>
        </span>
        <span className="flex min-w-0 items-center gap-sm">
          {badge && <Badge tone={badge.tone}>{badge.text}</Badge>}
          {asked === null && connection.testedAt !== null && (
            <span className="hidden text-text-2 sm:inline">{testedText(connection.testedAt)}</span>
          )}
          <ChevronRightIcon aria-hidden="true" className="size-4 text-text-2" />
        </span>
      </Link>
      {remedy !== null && may && (
        <RemedyButton
          companyId={props.companyId}
          entry={entry}
          connection={connection}
          remedy={remedy}
        />
      )}
    </div>
  )
}

function ConnectorHead(props: {
  entry: ConnectorEntry
  detail: string
  action: { ariaLabel: string; ghost: boolean; onLink: () => void } | null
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
        <Button
          size="sm"
          variant={props.action.ghost ? 'ghost' : 'default'}
          aria-label={props.action.ariaLabel}
          onClick={props.action.onLink}
        >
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
 * "Integrações": the outside systems the company linked, grouped by connector with each of its
 * connections, and the catalog it can still link from. An owner or an administrator links; a
 * member reads and is told who can (web W34, design V29), the Hub's `mayManage`.
 */
export function Integrations(props: CopyFacts) {
  const { t } = useTranslation('connectors')
  const { companyId } = route.useRouteContext()
  const { connectors, connections, mayManage } = useSuspenseQuery(connectionsQuery(companyId)).data
  const [linking, setLinking] = useState<ConnectorEntry>()
  const groups = connectors
    .map((entry) => ({ entry, own: connections.filter((one) => one.connector === entry.id) }))
    .filter((group) => group.own.length > 0)

  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-xl">
      <PageHeader
        title={t('page.title')}
        description={<p className="text-text-2">{t('integrations.lead')}</p>}
      />
      {!mayManage && <p className="text-text-2">{t('integrations.memberOnly')}</p>}
      <section aria-label={t('page.linked')} className="flex flex-col gap-md">
        <SectionTitle>{t('page.linked')}</SectionTitle>
        {groups.length === 0 ? (
          <Empty>{t('integrations.none')}</Empty>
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
                          ariaLabel: t('link.another', { name: entry.name }),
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
                          entry={entry}
                          lastRun={props.lastCopies.get(connection.id)}
                          may={{ connect: mayManage, copy: props.mayCopy }}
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
      <section aria-label={t('page.toLink')} className="flex flex-col gap-md">
        <SectionTitle>{t('page.toLink')}</SectionTitle>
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
