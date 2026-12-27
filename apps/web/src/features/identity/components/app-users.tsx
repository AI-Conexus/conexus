import type { CompanyAppPerson, CompanyId } from '@conexus/contracts'
import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SectionTitle } from '../../../components/list.tsx'
import { Pager } from '../../../components/pager.tsx'
import { Empty } from '../../../components/states.tsx'
import { textLink } from '../../../components/ui/button.tsx'
import { FramedTable, TableBody, TableCell, TableRow } from '../../../components/ui/table.tsx'
import { useIsMobile } from '../../../platform/use-mobile.ts'
import { companyAppAccessQuery, revokeEveryApp } from '../api/queries.ts'
import { ActionDialog, isGone } from './member-actions.tsx'

type Person = CompanyAppPerson

function RevokeEverywhere({ companyId, person }: { companyId: CompanyId; person: Person }) {
  const { t } = useTranslation('identity')
  const [open, setOpen] = useState(false)
  const send = useMutation(revokeEveryApp)
  return (
    <ActionDialog
      open={open}
      onOpenChange={setOpen}
      trigger={{
        label: t('appUsers.removeAll'),
        name: t('appUsers.removeAllOf', { name: person.name }),
        danger: true,
      }}
      title={t('appUsers.confirmTitle', { name: person.name })}
      description={t('appUsers.confirmText')}
      confirm={{ label: t('appUsers.removeAll'), pending: t('removing') }}
      write={send}
      onConfirm={() =>
        send.mutate(
          { params: { companyId, personId: person.personId } },
          { onSuccess: () => setOpen(false), onError: (error) => isGone(error) && setOpen(false) },
        )
      }
    />
  )
}

function Apps({ person }: { person: Person }) {
  const { t } = useTranslation('identity')
  return (
    <span className="flex flex-col gap-xs">
      {person.apps.map((app) => (
        <Link
          key={app.projectId}
          from="/$company"
          to="/$company/projects/$project/access"
          params={{ project: app.projectAddressName ?? app.projectId }}
          className={`${textLink} page-mark wrap-anywhere`}
        >
          {app.projectName}
          {app.role !== null &&
            (app.roleLabel === null ? (
              <span className="text-danger-text">{t('appUsers.staleRole')}</span>
            ) : (
              ` · ${app.roleLabel}`
            ))}
        </Link>
      ))}
    </span>
  )
}

/**
 * "Quem usa os apps": the people from outside the company with the apps they use, each app leading
 * to its Projeto's section; each person is taken from every app at once (step 18, H).
 */
export function AppUsers(props: { companyId: CompanyId; page: string | undefined }) {
  const { t } = useTranslation('identity')
  const { companyId, page } = props
  const { data } = useSuspenseQuery(companyAppAccessQuery(companyId, page))
  const phone = useIsMobile()
  return (
    <section className="flex flex-col gap-lg">
      <SectionTitle>{t('appUsers.title')}</SectionTitle>
      {data.people.length === 0 ? (
        <Empty>{t('appUsers.nobody')}</Empty>
      ) : (
        <FramedTable
          aria-label={t('appUsers.title')}
          columns={[
            { name: t('person') },
            { name: t('appUsers.apps'), leavesOnPhone: true },
            { name: t('actions') },
          ]}
        >
          <TableBody>
            {data.people.map((person) => (
              <TableRow key={person.personId}>
                <TableCell className="whitespace-normal px-sm">
                  <span className="flex flex-col gap-xs">
                    <span className="wrap-anywhere">{person.name}</span>
                    <span className="wrap-anywhere text-label text-text-2">{person.email}</span>
                    {phone && <Apps person={person} />}
                  </span>
                </TableCell>
                {!phone && (
                  <TableCell className="whitespace-normal px-sm">
                    <Apps person={person} />
                  </TableCell>
                )}
                <TableCell className="w-px px-sm">
                  <RevokeEverywhere companyId={companyId} person={person} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </FramedTable>
      )}
      <Pager next={data.next} param="apps" page={page} list={t('appUsers.title')} />
    </section>
  )
}
