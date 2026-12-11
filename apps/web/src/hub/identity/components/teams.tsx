import type { CompanyId, PersonId, TeamView } from '@conexus/hub-api'
import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import type { ComponentProps } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import {
  Form,
  FormAlert,
  SubmitButton,
  setServerError,
  TextField,
  useSchemaForm,
} from '../../../components/form.tsx'
import { List, Row, SectionTitle } from '../../../components/list.tsx'
import { Empty } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Dialog, DialogContent, DialogTrigger } from '../../../components/ui/dialog.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { companyQuery, everyMemberQuery } from '../api/queries.ts'
import {
  addToGroup,
  createGroup,
  removeGroup,
  renameGroup,
  takeFromGroup,
  teamsQuery,
} from '../api/team-queries.ts'
import { ActionDialog } from './member-actions.tsx'
import { PersonSelect } from './person-select.tsx'

export const TEAMS_TEXT = {
  empty: i18n.t('identity:teams.noneManage'),
  emptyForReader: i18n.t('identity:teams.none'),
  nobody: i18n.t('identity:teams.nobody'),
  failed: i18n.t('identity:teams.unreadable'),
  onlyManager: i18n.t('identity:teams.adminOnly'),
} as const

const route = getRouteApi('/_app/companies/$companyId_/settings/teams')

const Name = z.object({ name: z.string().trim().min(1) })

/** One field, the group's name, for creating a group and for renaming one. */
function NameDialog(props: {
  trigger: { label: string; name: string; primary?: boolean }
  title: string
  start: string
  send: (name: string) => Promise<unknown>
  confirm: { idle: string; pending: string }
}) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            variant={props.trigger.primary ? 'primary' : 'default'}
            size={props.trigger.primary ? 'default' : 'sm'}
            aria-label={props.trigger.name}
          />
        }
      >
        {props.trigger.label}
      </DialogTrigger>
      <DialogContent title={props.title}>
        <NameForm {...props} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}

/** Mounted with the dialog, so each opening starts from the name the group has now. */
function NameForm(props: {
  start: string
  send: (name: string) => Promise<unknown>
  confirm: { idle: string; pending: string }
  onDone: () => void
}) {
  const { t } = useTranslation('identity')
  const form = useSchemaForm(Name, { name: props.start })
  async function submit({ name }: z.output<typeof Name>) {
    try {
      await props.send(name)
      props.onDone()
    } catch (error) {
      setServerError(form, error)
    }
  }
  return (
    <Form form={form} onSubmit={submit}>
      <TextField
        name="name"
        label={t('teams.name')}
        type="text"
        autoComplete="off"
        invalid={t('teams.nameMissing')}
      />
      <FormAlert />
      <SubmitButton idle={props.confirm.idle} pending={props.confirm.pending} />
    </Form>
  )
}

/** An action outside the person's role: in sight and off, as the page's sentence says who can (V29). */
function Off(props: Omit<ComponentProps<typeof Button>, 'disabled'>) {
  return <Button size="sm" {...props} disabled />
}

/** "Pôr no grupo": the company's people who are not in it yet. */
function AddPerson({ companyId, team }: { companyId: CompanyId; team: TeamView }) {
  const { t } = useTranslation('identity')
  const members = useQuery(everyMemberQuery(companyId))
  const add = useMutation(addToGroup)
  const [chosen, setChosen] = useState<PersonId | null>(null)
  const inside = new Set(team.members.map((member) => member.personId))
  const outside = (members.data ?? []).filter((member) => !inside.has(member.personId))
  if (outside.length === 0) return null
  return (
    <div className="flex flex-col gap-sm">
      <div className="flex flex-wrap items-center gap-sm">
        <PersonSelect
          label={t('teams.personFor', { name: team.name })}
          people={outside}
          value={chosen}
          onChange={setChosen}
        />
        <Button
          size="sm"
          aria-label={t('teams.addTo', { name: team.name })}
          disabled={chosen === null || add.isPending}
          onClick={() => {
            if (chosen === null) return
            add.mutate(
              { companyId, teamId: team.id, personId: chosen },
              { onSuccess: () => setChosen(null) },
            )
          }}
        >
          {add.isPending ? t('teams.adding') : t('teams.add')}
        </Button>
      </div>
      {add.isError && <Alert tone="danger">{sentenceOf(add.error)}</Alert>}
    </div>
  )
}

function People(props: { companyId: CompanyId; team: TeamView; mayManage: boolean }) {
  const { t } = useTranslation('identity')
  const { companyId, team, mayManage } = props
  const take = useMutation(takeFromGroup)
  if (team.members.length === 0) return <p className="text-text-2">{TEAMS_TEXT.nobody}</p>
  return (
    <>
      <ul aria-label={t('teams.peopleOf', { name: team.name })} className="flex flex-col gap-xs">
        {team.members.map((member) => (
          <li key={member.personId} className="flex min-w-0 items-center justify-between gap-sm">
            <span className="wrap-anywhere">{member.name}</span>
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('teams.removeFrom', { name: member.name, name2: team.name })}
              disabled={!mayManage || take.isPending}
              onClick={() => take.mutate({ companyId, teamId: team.id, personId: member.personId })}
            >
              {t('teams.remove')}
            </Button>
          </li>
        ))}
      </ul>
      {take.isError && <Alert tone="danger">{sentenceOf(take.error)}</Alert>}
    </>
  )
}

function RemoveGroup({ companyId, team }: { companyId: CompanyId; team: TeamView }) {
  const { t } = useTranslation('identity')
  const [open, setOpen] = useState(false)
  const remove = useMutation(removeGroup)
  return (
    <ActionDialog
      open={open}
      onOpenChange={setOpen}
      trigger={{
        label: t('teams.delete'),
        name: t('teams.deleteGroup', { name: team.name }),
        danger: true,
      }}
      title={t('teams.deleteTitle', { name: team.name })}
      description={t('teams.deleteText')}
      confirm={{ label: t('teams.deleteConfirm'), pending: t('teams.deleting') }}
      write={remove}
      onConfirm={() =>
        remove.mutate({ companyId, teamId: team.id }, { onSuccess: () => setOpen(false) })
      }
    />
  )
}

function Group(props: { companyId: CompanyId; team: TeamView; mayManage: boolean }) {
  const { t } = useTranslation('identity')
  const { companyId, team, mayManage } = props
  const rename = useMutation(renameGroup)
  return (
    <Row>
      <section aria-label={team.name} className="flex flex-col gap-md px-sm py-md">
        <div className="flex flex-wrap items-center justify-between gap-sm">
          <SectionTitle>
            <span className="wrap-anywhere">{team.name}</span>
          </SectionTitle>
          <span className="flex gap-sm">
            {mayManage ? (
              <>
                <NameDialog
                  trigger={{
                    label: t('teams.rename'),
                    name: t('teams.renameGroup', { name: team.name }),
                  }}
                  title={t('teams.renameTitle', { name: team.name })}
                  start={team.name}
                  send={(name) => rename.mutateAsync({ companyId, teamId: team.id, name })}
                  confirm={{ idle: t('save'), pending: t('saving') }}
                />
                <RemoveGroup companyId={companyId} team={team} />
              </>
            ) : (
              <>
                <Off aria-label={t('teams.renameGroup', { name: team.name })}>
                  {t('teams.rename')}
                </Off>
                <Off variant="danger" aria-label={t('teams.deleteGroup', { name: team.name })}>
                  {t('teams.delete')}
                </Off>
              </>
            )}
          </span>
        </div>
        <People {...props} />
        {mayManage ? (
          <AddPerson companyId={companyId} team={team} />
        ) : (
          <Off className="self-start" aria-label={t('teams.addTo', { name: team.name })}>
            {t('teams.add')}
          </Off>
        )}
      </section>
    </Row>
  )
}

/**
 * Configurações, **Grupos**: every member reads the company's groups and who is in them; who the
 * Hub says manages them creates, renames, deletes, and puts and takes people. The others see
 * those actions off, with who can (web W34, design V29).
 */
export function Teams() {
  const { t } = useTranslation('identity')
  const { companyId } = route.useParams()
  const { may } = useSuspenseQuery(companyQuery(companyId)).data
  const { teams } = useSuspenseQuery(teamsQuery(companyId)).data
  const create = useMutation(createGroup)
  const mayManage = may.manageTeams
  return (
    <div className="flex max-w-column flex-col items-start gap-lg">
      {!mayManage && <p className="text-text-2">{TEAMS_TEXT.onlyManager}</p>}
      {teams.length === 0 ? (
        <Empty>{mayManage ? TEAMS_TEXT.empty : TEAMS_TEXT.emptyForReader}</Empty>
      ) : (
        <div className="w-full">
          <List>
            {teams.map((team) => (
              <Group key={team.id} companyId={companyId} team={team} mayManage={mayManage} />
            ))}
          </List>
        </div>
      )}
      {mayManage ? (
        <NameDialog
          trigger={{ label: t('teams.create'), name: t('teams.create'), primary: true }}
          title={t('teams.create')}
          start=""
          send={(name) => create.mutateAsync({ companyId, name })}
          confirm={{ idle: t('teams.create'), pending: t('creating') }}
        />
      ) : (
        <Off variant="primary" size="default">
          {t('teams.create')}
        </Off>
      )}
    </div>
  )
}

/** The page while it loads: the frame stays, and the groups are skeletons (web W17). */
export function TeamsPending() {
  const { t } = useTranslation('identity')
  return (
    <div role="status" aria-label={t('loading')} className="flex flex-col gap-md">
      {['a', 'b', 'c'].map((row) => (
        <Skeleton key={row} className="h-16 w-full" />
      ))}
    </div>
  )
}
