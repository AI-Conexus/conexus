import type { CompanyId, ProjectConnections, ProjectId } from '@conexus/contracts'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { List, Row } from '../../../components/list.tsx'
import { PageHeader } from '../../../components/page-header.tsx'
import { Empty, NotFound, ReadFailure } from '../../../components/states.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { Separator } from '../../../components/ui/separator.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { HubFailure, sentenceOf } from '../../../platform/hub.ts'
import { i18n, textOf } from '../../../platform/i18n.ts'
import {
  connectionsQuery,
  projectConnectionsQuery,
  sendRevoke,
} from '../../connectors/api/queries.ts'
import { ConnectorLogo } from '../../connectors/components/logo.tsx'
import { readingText, remedyText, stateBadge } from '../../connectors/utils/connection-sentences.ts'
import { ActionDialog } from '../../identity/components/member-actions.tsx'
import { GrantDialog } from './grant-dialog.tsx'

type Scope = { companyId: CompanyId; projectId: ProjectId }
type Group = ProjectConnections['connectors'][number]
type Line = Group['connections'][number]

/** "Tirar": the confirmation says what stops working in the Projeto, as "Liberar" says what it gives. */
function Revoke(props: Scope & { line: Line; connectorName: string }) {
  const { t } = useTranslation('projects')
  const { companyId, projectId, line } = props
  const [open, setOpen] = useState(false)
  const revoke = useMutation(sendRevoke)
  return (
    <ActionDialog
      open={open}
      onOpenChange={setOpen}
      trigger={{
        label: i18n.t('connectors:project.revoke'),
        name: `${i18n.t('connectors:project.revoke')}: ${line.name}`,
        danger: true,
      }}
      title={t('integrations.revokeTitle', { name: line.name })}
      description={i18n.t('connectors:project.revokeConfirm', { name: props.connectorName })}
      confirm={{ label: i18n.t('connectors:project.revoke'), pending: t('removing') }}
      write={revoke}
      onConfirm={() =>
        revoke.mutate(
          { params: { companyId, projectId, connectionId: line.id } },
          { onSuccess: () => setOpen(false) },
        )
      }
    />
  )
}

/** What the person may do on a line, by what the server says the Projeto does with it: Tirar if released; else Liberar, unless the connection does not work (the line says how to fix it) or a `one` connector already releases another, which it names. */
function Action(props: Scope & { group: Group; line: Line; mayManage: boolean }) {
  const { group, line } = props
  if (!props.mayManage) return null
  if (line.access.kind === 'READS' || line.access.kind === 'RELEASED_NOT_WORKING')
    return (
      <Revoke
        companyId={props.companyId}
        projectId={props.projectId}
        line={line}
        connectorName={group.connector.name}
      />
    )
  if (line.access.kind === 'NOT_RELEASED_NOT_WORKING') return null
  const taken =
    group.perProject === 'one' ? group.connections.find((one) => 'grant' in one.access) : undefined
  if (taken !== undefined) {
    return (
      <span className="text-text-2">
        {i18n.t('connectors:project.oneAtATime', {
          connector: group.connector.name,
          taken: taken.name,
        })}
      </span>
    )
  }
  return (
    <GrantDialog
      companyId={props.companyId}
      projectId={props.projectId}
      connectionId={line.id}
      connectionName={line.name}
      connectorName={group.connector.name}
    />
  )
}

function Connection(
  props: Scope & {
    group: Group
    line: Line
    mayManage: boolean
    auth: Parameters<typeof stateBadge>[1]
  },
) {
  const { line, group } = props
  const badge = stateBadge({ state: line.state }, props.auth)
  const remedy = remedyText(line.access, line.state)
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-md gap-y-sm border-b border-line px-sm py-md last:border-b-0">
      <span className="flex min-w-0 flex-col gap-xs">
        <span className="flex flex-wrap items-center gap-x-sm gap-y-xs">
          <span className="wrap-anywhere font-medium">{line.name}</span>
          {badge && <Badge tone={badge.tone}>{badge.text}</Badge>}
        </span>
        <span className="text-text-2">
          {readingText(line.access)}
          {line.account !== null &&
            i18n.t('projects:integrations.account', { label: line.account.label })}
        </span>
        {remedy !== null && props.mayManage && (
          <Link
            from="/$company"
            to="/$company/data/sources/$connection"
            params={{ connection: line.slug }}
            className={`${buttonVariants({ variant: 'ghost', size: 'sm' })} w-fit`}
          >
            {remedy}
          </Link>
        )}
      </span>
      <Action {...props} group={group} />
    </li>
  )
}

function Loading() {
  return (
    <div className="flex flex-col gap-md">
      <span className="sr-only" role="status">
        {i18n.t('connectors:project.loading')}
      </span>
      <Skeleton className="h-12" />
      <Skeleton className="h-12" />
    </div>
  )
}

/**
 * Integrações do Projeto: the company's connections, by connector, with whether this Projeto may
 * read each (the founder's S1: the whole connection). The owner and the administrators grant and
 * take away; a member reads and is told who can. A connector that serves one connection per
 * Projeto leaves Liberar on no other line while one is read, and says which to take away first.
 */
export function ProjectIntegrations(scope: Scope) {
  const { companyId, projectId } = scope
  const read = useQuery(projectConnectionsQuery(companyId, projectId))
  const company = useQuery(connectionsQuery(companyId))
  if (read.error instanceof HubFailure && read.error.code === 'NOT_FOUND') return <NotFound />
  // The lines say what the Projeto reads and the company's list says who may change it, so the page
  // waits for both and fails with either.
  const failure = read.error ?? company.error ?? undefined
  const shown = read.data !== undefined && company.data !== undefined
  const mayManage = company.data?.mayManage === true
  const groups = read.data?.connectors.filter((group) => group.connections.length > 0)
  return (
    <section className="mx-auto flex w-full max-w-page flex-col gap-lg">
      <PageHeader title={i18n.t('connectors:project.lead')} />
      {shown && !mayManage && <p className="text-text-2">{i18n.t('connectors:askManager')}</p>}
      {failure === undefined && !shown && <Loading />}
      {failure !== undefined && (
        <ReadFailure
          text={sentenceOf(failure)}
          onRetry={() => void Promise.all([read.refetch(), company.refetch()])}
        />
      )}
      {shown && groups?.length === 0 && (
        <div className="flex flex-col items-start gap-sm">
          <Empty>{i18n.t('connectors:project.noCompanyConnections')}</Empty>
          {mayManage && (
            <Link
              from="/$company"
              to="/$company/data/sources"
              search={{ view: 'connectors' }}
              className={`${buttonVariants({ variant: 'ghost', size: 'sm' })} w-fit`}
            >
              {i18n.t('connectors:project.linkInCompany')}
            </Link>
          )}
        </div>
      )}
      {shown && groups !== undefined && groups.length > 0 && (
        <List>
          {groups.map((group) => (
            <Row key={group.connector.id}>
              <div className="flex items-center gap-md px-sm py-md">
                <ConnectorLogo entry={group.connector} />
                <span className="font-medium">{group.connector.name}</span>
                <Badge>{textOf(group.connector.category.label)}</Badge>
              </div>
              <div className="ml-md sm:ml-14">
                <Separator />
                <ul>
                  {group.connections.map((line) => (
                    <Connection
                      key={line.id}
                      {...scope}
                      group={group}
                      line={line}
                      mayManage={mayManage}
                      auth={group.connector.auth}
                    />
                  ))}
                </ul>
              </div>
            </Row>
          ))}
        </List>
      )}
    </section>
  )
}
