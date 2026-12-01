import type { CompanyId, PersonId, ProjectId, ProjectPeople, ProjectPerson } from '@conexus/hub-api'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { HubFailure, sentenceOf } from '../../platform/hub.ts'
import { Alert } from '../../ui/alert.tsx'
import { Button } from '../../ui/button.tsx'
import { SectionTitle } from '../../ui/list.tsx'
import { Skeleton } from '../../ui/skeleton.tsx'
import { Empty, NotFound, ReadFailure } from '../../ui/states.tsx'
import { FramedTable, TableBody, TableCell, TableRow } from '../../ui/table.tsx'
import { ActionDialog, isGone } from '../identity/public.ts'
import { PersonSelect } from './person-select.tsx'
import { projectPeopleQuery, sendProjectShare, sendProjectUnshare } from './queries.ts'

type Scope = { companyId: CompanyId; projectId: ProjectId }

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
        <PersonSelect people={people} value={chosen} onChange={setChosen} />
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
  const { companyId, projectId, people, mayShareWith } = props
  return (
    <>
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
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </FramedTable>
      )}
      {mayShareWith.length > 0 && (
        <Share companyId={companyId} projectId={projectId} people={mayShareWith} />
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

/** Pessoas no Projeto: who is in it, who created it, and, for who may, sharing and taking out. */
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
