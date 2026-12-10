import type { CompanyId, PersonId, ProjectId, ProjectPeople, ProjectPerson } from '@conexus/hub-api'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { SectionTitle } from '../../../components/list.tsx'
import { Empty, NotFound, ReadFailure } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { FramedTable, TableBody, TableCell, TableRow } from '../../../components/ui/table.tsx'
import { HubFailure, sentenceOf } from '../../../platform/hub.ts'
import { ActionDialog, isGone } from '../../identity/components/member-actions.tsx'
import { PersonSelect } from '../../identity/components/person-select.tsx'
import { projectPeopleQuery, sendProjectShare, sendProjectUnshare } from '../api/queries.ts'

type Scope = { companyId: CompanyId; projectId: ProjectId }

const WHO_CAN = {
  withCreator:
    'Só quem criou o Projeto, o dono ou um administrador pode compartilhar e tirar pessoas.',
  withoutCreator: 'Só o dono ou um administrador pode compartilhar e tirar pessoas.',
} as const

function TakeOut({ companyId, projectId, person }: Scope & { person: ProjectPerson }) {
  const [open, setOpen] = useState(false)
  const send = useMutation(sendProjectUnshare)
  return (
    <ActionDialog
      open={open}
      onOpenChange={setOpen}
      trigger={{ label: 'Tirar', name: `Tirar: ${person.name}`, danger: true }}
      title={`Tirar ${person.name} do Projeto?`}
      description="A próxima ação dele neste Projeto é recusada."
      confirm={{ label: 'Tirar', pending: 'Tirando…' }}
      write={send}
      onConfirm={() =>
        send.mutate(
          { params: { companyId, projectId, personId: person.personId } },
          { onSuccess: () => setOpen(false), onError: (error) => isGone(error) && setOpen(false) },
        )
      }
    />
  )
}

/** "Compartilhar": a member who builds and is not in the Projeto yet. */
function Share(props: Scope & { people: ProjectPeople['mayShareWith'] }) {
  const { companyId, projectId, people } = props
  const send = useMutation(sendProjectShare)
  const [chosen, setChosen] = useState<PersonId | null>(null)
  return (
    <div className="flex flex-col gap-sm">
      <div className="flex flex-wrap items-center gap-sm">
        <PersonSelect label="Pessoa" people={people} value={chosen} onChange={setChosen} />
        <Button
          size="sm"
          disabled={chosen === null || send.isPending}
          onClick={() => {
            if (chosen === null) return
            send.mutate(
              { params: { companyId, projectId, personId: chosen } },
              { onSuccess: () => setChosen(null) },
            )
          }}
        >
          Compartilhar
        </Button>
      </div>
      {send.isError && <Alert tone="danger">{sentenceOf(send.error)}</Alert>}
    </div>
  )
}

function List(props: Scope & ProjectPeople) {
  const { companyId, projectId, people, mayShare, mayShareWith } = props
  const whoCan = people.some((person) => person.creator)
    ? WHO_CAN.withCreator
    : WHO_CAN.withoutCreator
  return (
    <>
      {!mayShare && <p className="text-text-2">{whoCan}</p>}
      {people.length === 0 ? (
        <Empty>Só o dono e os administradores veem este Projeto.</Empty>
      ) : (
        <FramedTable
          aria-label="Pessoas no Projeto"
          columns={[{ name: 'Pessoa' }, { name: 'Ações', width: 'w-24 lg:w-40' }]}
        >
          <TableBody>
            {people.map((person) => (
              <TableRow key={person.personId}>
                <TableCell className="whitespace-normal px-sm">
                  <span className="flex flex-col gap-xs">
                    <span className="wrap-anywhere">{person.name}</span>
                    <span className="wrap-anywhere text-label text-text-2">{person.email}</span>
                    {person.creator && (
                      <span className="text-label text-text-2">criou o Projeto</span>
                    )}
                  </span>
                </TableCell>
                <TableCell className="px-sm">
                  {person.mayRemove && (
                    <TakeOut companyId={companyId} projectId={projectId} person={person} />
                  )}
                  {/* The creator's row stays bare, as on the creator's own screen. */}
                  {!mayShare && !person.creator && (
                    <Button
                      size="sm"
                      variant="danger"
                      disabled
                      aria-label={`Tirar: ${person.name}`}
                    >
                      Tirar
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </FramedTable>
      )}
      {mayShareWith.length > 0 && (
        <Share companyId={companyId} projectId={projectId} people={mayShareWith} />
      )}
      {!mayShare && (
        <Button size="sm" disabled className="self-start">
          Compartilhar
        </Button>
      )}
    </>
  )
}

function Loading() {
  return (
    <div role="status" aria-label="Carregando" className="flex flex-col gap-md">
      <Skeleton className="h-12" />
      <Skeleton className="h-12" />
    </div>
  )
}

/** Pessoas no Projeto: who is in it, who created it, and sharing and taking out, off for who may not (design V29). */
export function PeopleInProject(scope: Scope) {
  const read = useQuery(projectPeopleQuery(scope.companyId, scope.projectId))
  if (read.error instanceof HubFailure && read.error.code === 'NOT_FOUND') return <NotFound />
  return (
    <section className="mx-auto flex w-full max-w-page flex-col gap-lg">
      <SectionTitle>Pessoas no Projeto</SectionTitle>
      {read.isPending && <Loading />}
      {read.isError && (
        <ReadFailure text={sentenceOf(read.error)} onRetry={() => void read.refetch()} />
      )}
      {read.data !== undefined && <List {...scope} {...read.data} />}
    </section>
  )
}
