import type { CompanyId, ProjectId } from '@conexus/hub-api'
import { PersonId } from '@conexus/hub-api'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { sentenceOf } from '../../platform/hub.ts'
import { Alert } from '../../ui/alert.tsx'
import { Button } from '../../ui/button.tsx'
import { ChoiceSelect } from '../../ui/select.tsx'
import { everyMemberQuery } from '../identity/public.ts'
import { sendPublisher } from './queries.ts'

export const UNANSWERED_TEXT = {
  notice:
    'Quem publicou este app não responde mais por ele. Ele não lê nenhum sistema até alguém responder.',
  passTo: 'Passar para…',
  pass: 'Passar',
} as const

/**
 * The published app nobody answers for (card of step C, U4): the notice for every member, and for
 * who decides the requests, **Passar para…** a person the Hub then checks publishes and reaches
 * what the app declares.
 */
export function Unanswered(props: {
  companyId: CompanyId
  projectId: ProjectId
  mayReassign: boolean
}) {
  return (
    <div className="flex flex-col gap-sm border-b border-line p-md max-md:p-sm">
      <Alert tone="danger">{UNANSWERED_TEXT.notice}</Alert>
      {props.mayReassign && <PassTo {...props} />}
    </div>
  )
}

function PassTo(props: { companyId: CompanyId; projectId: ProjectId }) {
  const { companyId, projectId } = props
  const members = useQuery(everyMemberQuery(companyId))
  const [chosen, setChosen] = useState('')
  const send = useMutation(sendPublisher)
  const items = (members.data ?? []).map((member) => ({
    value: member.personId,
    label: member.name,
  }))
  const picked = items.find((item) => item.value === chosen)
  return (
    <div className="flex flex-wrap items-center gap-sm">
      <ChoiceSelect
        label={UNANSWERED_TEXT.passTo}
        placeholder={UNANSWERED_TEXT.passTo}
        value={chosen}
        items={items}
        onValueChange={(next) => setChosen(next ?? '')}
        disabled={members.data === undefined}
        className="w-full md:w-64"
      />
      <Button
        size="sm"
        disabled={picked === undefined || send.isPending}
        onClick={() => {
          if (picked === undefined) return
          send.mutate({
            params: { companyId, projectId },
            body: { personId: PersonId.parse(picked.value) },
          })
        }}
      >
        {UNANSWERED_TEXT.pass}
      </Button>
      {send.isError && <Alert tone="danger">{sentenceOf(send.error)}</Alert>}
      {members.isError && <Alert tone="danger">{sentenceOf(members.error)}</Alert>}
    </div>
  )
}
