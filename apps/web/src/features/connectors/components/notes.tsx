import type { CompanyId, ConnectionId, ConnectionNote } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SectionTitle } from '../../../components/list.tsx'
import { Empty } from '../../../components/states.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { ActionDialog, isGone } from '../../identity/components/member-actions.tsx'
import { sendNoteDeletion } from '../api/queries.ts'
import { approvedText, provedText } from '../utils/connection-sentences.ts'

function Entry(props: {
  companyId: CompanyId
  connectionId: ConnectionId
  note: ConnectionNote
  mayManage: boolean
}) {
  const { t } = useTranslation('connectors')
  const { companyId, connectionId, note } = props
  const [open, setOpen] = useState(false)
  const erase = useMutation(sendNoteDeletion)
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-md gap-y-sm border-b border-line px-sm py-md last:border-b-0">
      <span className="flex min-w-0 flex-col gap-xs">
        <span className="wrap-anywhere font-medium">{note.concept}</span>
        <code className="wrap-anywhere font-mono text-fact">{note.mapping}</code>
        <span className="text-label text-text-2">{provedText(note)}</span>
        <span className="text-label text-text-2">{approvedText(note)}</span>
      </span>
      {!props.mayManage && (
        <Button variant="ghost" disabled aria-label={`${t('notebook.erase')}: ${note.concept}`}>
          {t('notebook.erase')}
        </Button>
      )}
      {props.mayManage && (
        <ActionDialog
          open={open}
          onOpenChange={setOpen}
          trigger={{
            label: t('notebook.erase'),
            name: `${t('notebook.erase')}: ${note.concept}`,
            danger: true,
          }}
          title={t('notebook.eraseTitle', { concept: note.concept })}
          description={t('notebook.eraseDescription')}
          confirm={{
            label: t('notebook.erase'),
            pending: t('notebook.erasing'),
          }}
          write={erase}
          onConfirm={() =>
            erase.mutate(
              { params: { companyId, connectionId, concept: note.concept } },
              { onSuccess: () => setOpen(false), onError: (e) => isGone(e) && setOpen(false) },
            )
          }
        />
      )}
    </li>
  )
}

/** The notebook of a connection: what the Builder or the Assistant proved about the system's names, never a value. The owner and the administrators erase an entry (`mayManage`); a member reads. */
export function Notebook(props: {
  companyId: CompanyId
  connectionId: ConnectionId
  notes: readonly ConnectionNote[]
  mayManage: boolean
}) {
  const { t } = useTranslation('connectors')
  return (
    <section aria-label={t('notebook.title')} className="flex flex-col gap-md">
      <SectionTitle>{t('notebook.title')}</SectionTitle>
      {props.notes.length === 0 ? (
        <Empty>{t('notebook.empty')}</Empty>
      ) : (
        <ul className="flex flex-col border-y border-line">
          {props.notes.map((note) => (
            <Entry
              key={note.concept}
              companyId={props.companyId}
              connectionId={props.connectionId}
              note={note}
              mayManage={props.mayManage}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
