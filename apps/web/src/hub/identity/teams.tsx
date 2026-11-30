import type { CompanyId, PersonId, TeamView } from '@conexus/hub-api'
import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import type { ComponentProps } from 'react'
import { useState } from 'react'
import { z } from 'zod'
import { sentenceOf } from '../../platform/hub.ts'
import { Alert } from '../../ui/alert.tsx'
import { Button } from '../../ui/button.tsx'
import { Dialog, DialogContent, DialogTrigger } from '../../ui/dialog.tsx'
import {
  Form,
  FormAlert,
  SubmitButton,
  setServerError,
  TextField,
  useSchemaForm,
} from '../../ui/form.tsx'
import { List, Row, SectionTitle } from '../../ui/list.tsx'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.tsx'
import { Skeleton } from '../../ui/skeleton.tsx'
import { Empty } from '../../ui/states.tsx'
import { ActionDialog } from './member-actions.tsx'
import { companyQuery, everyMemberQuery } from './queries.ts'
import {
  addToGroup,
  createGroup,
  removeGroup,
  renameGroup,
  takeFromGroup,
  teamsQuery,
} from './team-queries.ts'

export const TEAMS_TEXT = {
  empty: 'Nenhum grupo ainda. Crie um para dar acesso a várias pessoas de uma vez.',
  emptyForReader: 'Nenhum grupo ainda.',
  nobody: 'Ninguém neste grupo.',
  failed: 'Não deu para ler os grupos. Tente de novo.',
  onlyManager:
    'Só o dono ou um administrador cria, renomeia e apaga grupos, e põe ou tira pessoas.',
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
        label="Nome do grupo"
        type="text"
        autoComplete="off"
        invalid="Escreva um nome."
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
  const members = useQuery(everyMemberQuery(companyId))
  const add = useMutation(addToGroup)
  const [chosen, setChosen] = useState<PersonId | null>(null)
  const inside = new Set(team.members.map((member) => member.personId))
  const outside = (members.data ?? []).filter((member) => !inside.has(member.personId))
  if (outside.length === 0) return null
  const items = outside.map((member) => ({ value: member.personId, label: member.name }))
  return (
    <div className="flex flex-col gap-sm">
      <div className="flex flex-wrap items-center gap-sm">
        <Select value={chosen} onValueChange={setChosen} items={items}>
          <SelectTrigger aria-label={`Pessoa para ${team.name}`} className="w-full md:w-64">
            <SelectValue placeholder="Escolha uma pessoa" />
          </SelectTrigger>
          <SelectContent>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          size="sm"
          aria-label={`Pôr no grupo ${team.name}`}
          disabled={chosen === null || add.isPending}
          onClick={() => {
            if (chosen === null) return
            add.mutate(
              { companyId, teamId: team.id, personId: chosen },
              { onSuccess: () => setChosen(null) },
            )
          }}
        >
          {add.isPending ? 'Pondo…' : 'Pôr no grupo'}
        </Button>
      </div>
      {add.isError && <Alert tone="danger">{sentenceOf(add.error)}</Alert>}
    </div>
  )
}

function People(props: { companyId: CompanyId; team: TeamView; mayManage: boolean }) {
  const { companyId, team, mayManage } = props
  const take = useMutation(takeFromGroup)
  if (team.members.length === 0) return <p className="text-text-2">{TEAMS_TEXT.nobody}</p>
  return (
    <>
      <ul aria-label={`Pessoas de ${team.name}`} className="flex flex-col gap-xs">
        {team.members.map((member) => (
          <li key={member.personId} className="flex min-w-0 items-center justify-between gap-sm">
            <span className="wrap-anywhere">{member.name}</span>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Tirar ${member.name} de ${team.name}`}
              disabled={!mayManage || take.isPending}
              onClick={() => take.mutate({ companyId, teamId: team.id, personId: member.personId })}
            >
              Tirar
            </Button>
          </li>
        ))}
      </ul>
      {take.isError && <Alert tone="danger">{sentenceOf(take.error)}</Alert>}
    </>
  )
}

function RemoveGroup({ companyId, team }: { companyId: CompanyId; team: TeamView }) {
  const [open, setOpen] = useState(false)
  const remove = useMutation(removeGroup)
  return (
    <ActionDialog
      open={open}
      onOpenChange={setOpen}
      trigger={{ label: 'Apagar', name: `Apagar o grupo ${team.name}`, danger: true }}
      title={`Apagar o grupo ${team.name}?`}
      description="As pessoas continuam na empresa."
      confirm={{ label: 'Apagar grupo', pending: 'Apagando…' }}
      write={remove}
      onConfirm={() =>
        remove.mutate({ companyId, teamId: team.id }, { onSuccess: () => setOpen(false) })
      }
    />
  )
}

function Group(props: { companyId: CompanyId; team: TeamView; mayManage: boolean }) {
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
                  trigger={{ label: 'Renomear', name: `Renomear o grupo ${team.name}` }}
                  title={`Renomear ${team.name}`}
                  start={team.name}
                  send={(name) => rename.mutateAsync({ companyId, teamId: team.id, name })}
                  confirm={{ idle: 'Salvar', pending: 'Salvando…' }}
                />
                <RemoveGroup companyId={companyId} team={team} />
              </>
            ) : (
              <>
                <Off aria-label={`Renomear o grupo ${team.name}`}>Renomear</Off>
                <Off variant="danger" aria-label={`Apagar o grupo ${team.name}`}>
                  Apagar
                </Off>
              </>
            )}
          </span>
        </div>
        <People {...props} />
        {mayManage ? (
          <AddPerson companyId={companyId} team={team} />
        ) : (
          <Off className="self-start" aria-label={`Pôr no grupo ${team.name}`}>
            Pôr no grupo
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
          trigger={{ label: 'Criar grupo', name: 'Criar grupo', primary: true }}
          title="Criar grupo"
          start=""
          send={(name) => create.mutateAsync({ companyId, name })}
          confirm={{ idle: 'Criar grupo', pending: 'Criando…' }}
        />
      ) : (
        <Off variant="primary" size="default">
          Criar grupo
        </Off>
      )}
    </div>
  )
}

/** The page while it loads: the frame stays, and the groups are skeletons (web W17). */
export function TeamsPending() {
  return (
    <div role="status" aria-label="Carregando" className="flex flex-col gap-md">
      {['a', 'b', 'c'].map((row) => (
        <Skeleton key={row} className="h-16 w-full" />
      ))}
    </div>
  )
}
