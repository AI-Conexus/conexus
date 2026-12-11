import type { CompanyId, CompanyNetworkDomain } from '@conexus/hub-api'
import { DEVELOPMENT_HOSTS } from '@conexus/hub-api'
import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import type { ErrorComponentProps } from '@tanstack/react-router'
import { getRouteApi } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { List, Row, rowBody } from '../../../components/list.tsx'
import { PageHeader } from '../../../components/page-header.tsx'
import { SettingsSection } from '../../../components/settings-section.tsx'
import { Empty, Loading, RouteReadFailure } from '../../../components/states.tsx'
import { dayOf } from '../../../platform/dates.ts'
import { i18n } from '../../../platform/i18n.ts'
import { companyQuery } from '../../identity/api/queries.ts'
import { ActionDialog, isGone } from '../../identity/components/member-actions.tsx'
import {
  networkDomainsQuery,
  openAllNetworkQuery,
  removeNetworkDomainMutation,
} from '../api/queries.ts'
import { AddDomain } from './add-domain.tsx'
import { Fact, StarCoverage } from './domain-words.tsx'
import { OpenAll } from './open-all.tsx'

const route = getRouteApi('/_app/companies/$companyId_/settings/network')

function RemoveDomain({ companyId, row }: { companyId: CompanyId; row: CompanyNetworkDomain }) {
  const { t } = useTranslation('network')
  const [open, setOpen] = useState(false)
  const send = useMutation(removeNetworkDomainMutation)
  function remove() {
    send.mutate(
      { params: { companyId, domainId: row.id } },
      { onSuccess: () => setOpen(false), onError: (error) => isGone(error) && setOpen(false) },
    )
  }
  return (
    <ActionDialog
      open={open}
      onOpenChange={setOpen}
      trigger={{
        label: t('list.remove'),
        name: t('list.removeDomain', { domain: row.domain }),
        danger: true,
      }}
      title={t('list.confirmTitle', { domain: row.domain })}
      description={t('list.confirmText')}
      confirm={{ label: t('list.remove'), pending: t('list.removing') }}
      write={send}
      onConfirm={remove}
    />
  )
}

function grantedLine({ grantedBy, grantedAt }: CompanyNetworkDomain): string {
  const day = dayOf(grantedAt)
  return grantedBy === null
    ? i18n.t('network:list.grantedOn', { day })
    : i18n.t('network:list.grantedBy', { grantedBy, day })
}

function DomainRow(props: { companyId: CompanyId; row: CompanyNetworkDomain; may: boolean }) {
  const { row } = props
  return (
    <Row>
      <div className={rowBody({ kind: 'wrapping' })}>
        <div className="flex min-w-0 flex-1 flex-col gap-xs wrap-anywhere">
          <span className="font-mono text-fact font-semibold">{row.domain}</span>
          {row.domain.startsWith('*.') && (
            <span className="text-label text-text-2">
              <StarCoverage base={row.domain.slice(2)} />
            </span>
          )}
          <span className="text-label text-text-2">{row.reason}</span>
          <span className="text-label text-text-2">{grantedLine(row)}</span>
        </div>
        {props.may && <RemoveDomain companyId={props.companyId} row={row} />}
      </div>
    </Row>
  )
}

function CompanyDomains({ companyId, may }: { companyId: CompanyId; may: boolean }) {
  const { t } = useTranslation('network')
  const { domains } = useSuspenseQuery(networkDomainsQuery(companyId)).data
  const { open } = useSuspenseQuery(openAllNetworkQuery(companyId)).data
  return (
    <SettingsSection
      id="company-domains"
      title={t('list.title')}
      description={t('list.description')}
    >
      {open !== null && <p className="border-warning border-l-2 pl-sm">{t('list.noLimit')}</p>}
      {may ? (
        <div>
          <AddDomain companyId={companyId} />
        </div>
      ) : (
        <p className="text-text-2">{t('list.adminOnly')}</p>
      )}
      {domains.length === 0 ? (
        <Empty>{t('list.none')}</Empty>
      ) : (
        <List>
          {domains.map((row) => (
            <DomainRow key={row.id} companyId={companyId} row={row} may={may} />
          ))}
        </List>
      )}
    </SettingsSection>
  )
}

export function NetworkSettings() {
  const { t } = useTranslation('network')
  const { companyId } = route.useParams()
  const { may } = useSuspenseQuery(companyQuery(companyId)).data
  return (
    <div className="flex flex-col gap-2xl">
      <SettingsSection
        id="development"
        title={t('builtIn.title')}
        description={t('builtIn.description')}
      >
        <List>
          {DEVELOPMENT_HOSTS.map((host) => (
            <Row key={host}>
              <div className={rowBody({ kind: 'wrapping' })}>
                <Fact>{host}</Fact>
              </div>
            </Row>
          ))}
        </List>
      </SettingsSection>
      <OpenAll companyId={companyId} may={may.openAllNetwork} />
      <CompanyDomains companyId={companyId} may={may.manageNetwork} />
    </div>
  )
}

function UnopenedSection({ children }: { children: ReactNode }) {
  const { t } = useTranslation('network')
  return (
    <div className="flex flex-col gap-xl">
      <PageHeader level="settings" title={t('title')} />
      {children}
    </div>
  )
}

export function NetworkPending() {
  return (
    <UnopenedSection>
      <Loading />
    </UnopenedSection>
  )
}

export function NetworkReadFailure(props: ErrorComponentProps) {
  return (
    <UnopenedSection>
      <RouteReadFailure {...props} />
    </UnopenedSection>
  )
}
