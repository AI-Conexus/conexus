import type { CompanyId, ConnectionId, ProjectId } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { i18n } from '../../../platform/i18n.ts'
import { sendGrant } from '../../connectors/api/queries.ts'
import { ActionDialog } from '../../identity/components/member-actions.tsx'

/**
 * "Liberar para ler": the confirmation says what the grant gives, the whole connection. The list is
 * read again whether it was granted or refused (the cache's central invalidation, web W12).
 */
export function GrantDialog(props: {
  companyId: CompanyId
  projectId: ProjectId
  connectionId: ConnectionId
  connectionName: string
  connectorName: string
}) {
  const { t } = useTranslation('projects')
  const { companyId, projectId, connectionId } = props
  const [open, setOpen] = useState(false)
  const grant = useMutation(sendGrant)
  return (
    <ActionDialog
      open={open}
      onOpenChange={setOpen}
      trigger={{
        label: i18n.t('connectors:project.grant'),
        name: `${i18n.t('connectors:project.grant')}: ${props.connectionName}`,
        danger: false,
      }}
      title={t('grant.title', { connectionName: props.connectionName })}
      description={i18n.t('connectors:project.grantConfirm', { name: props.connectorName })}
      confirm={{ label: t('grant.allow'), pending: t('grant.allowing') }}
      write={grant}
      onConfirm={() =>
        grant.mutate(
          { params: { companyId, projectId, connectionId } },
          { onSuccess: () => setOpen(false) },
        )
      }
    />
  )
}
