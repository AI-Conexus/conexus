// In the app: src/routes/chamado.tsx
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { formatDistanceToNow } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { Controller, useForm } from 'react-hook-form'
import { STATUSES, TicketStatusBadge } from '@/components/ticket-status'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { toast } from '@/components/ui/toast'
import { changeStatus, getTicket, StatusChange, TICKET_STATUSES, type Ticket } from '@/data/tickets'
import { formatDate, formatDateTime } from '@/lib/format'

const route = getRouteApi('/chamados/$id')

export function TicketScreen() {
  const id = Number(route.useParams().id)
  const ticket = useQuery({ queryKey: ['getTicket', { id }], queryFn: () => getTicket(id) })

  return (
    <section className="space-y-6">
      <Link to="/chamados" className="text-sm text-muted-foreground hover:text-foreground">
        Voltar aos chamados
      </Link>
      {ticket.isPending ? (
        <Skeleton className="h-72 w-full" />
      ) : ticket.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Não foi possível carregar o chamado</AlertTitle>
          <AlertDescription>
            <Button variant="outline" onClick={() => ticket.refetch()}>
              Tentar de novo
            </Button>
          </AlertDescription>
        </Alert>
      ) : ticket.data === null ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Chamado não encontrado</EmptyTitle>
            <EmptyDescription>Ele não existe, ou o link está incompleto.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <TicketRecord ticket={ticket.data} />
      )}
    </section>
  )
}

function TicketRecord({ ticket }: { ticket: Ticket }) {
  return (
    <>
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold">{ticket.subject}</h1>
          <TicketStatusBadge status={ticket.status} />
        </div>
        <p className="text-sm text-muted-foreground">
          Aberto por {ticket.requesterName} em {formatDate(ticket.openedAt)}
        </p>
      </div>
      <p className="whitespace-pre-line">{ticket.description}</p>
      <ChangeStatus ticket={ticket} />
      <h2 className="font-medium">Histórico</h2>
      <ol className="space-y-4">
        {ticket.history.map((entry) => (
          <li key={entry.id} className="border-l-2 pl-3 text-sm">
            <p>{STATUSES[entry.status].label}</p>
            {entry.note ? <p>{entry.note}</p> : null}
            <time
              dateTime={entry.at}
              title={formatDateTime(entry.at)}
              className="text-xs text-muted-foreground"
            >
              {formatDistanceToNow(entry.at, { addSuffix: true, locale: ptBR })}
            </time>
          </li>
        ))}
      </ol>
    </>
  )
}

const CHOICES = TICKET_STATUSES.map((value) => ({ value, label: STATUSES[value].label }))

function ChangeStatus({ ticket }: { ticket: Ticket }) {
  const queryClient = useQueryClient()
  const form = useForm<StatusChange>({
    resolver: zodResolver(StatusChange),
    defaultValues: { status: ticket.status, note: '' },
  })
  const change = useMutation({
    mutationFn: (input: StatusChange) => changeStatus(ticket.id, input),
    onSuccess: async (_, input) => {
      // The record, the list and the chart all show tickets, whatever input they were loaded with.
      await queryClient.invalidateQueries()
      toast.add({ title: 'Situação salva até recarregar a página', type: 'success' })
      form.reset({ status: input.status, note: '' })
    },
  })

  return (
    <form
      onSubmit={form.handleSubmit((values) => change.mutate(values))}
      noValidate
      className="max-w-xl"
    >
      <FieldGroup>
        <Controller
          control={form.control}
          name="status"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="status">Situação</FieldLabel>
              <Select items={CHOICES} value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id="status" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CHOICES.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Field data-invalid={Boolean(form.formState.errors.note)}>
          <FieldLabel htmlFor="note">O que aconteceu</FieldLabel>
          <Textarea id="note" rows={3} {...form.register('note')} />
          <FieldError errors={[form.formState.errors.note]} />
        </Field>
        {change.isError ? <FieldError>Não foi possível salvar. Tente de novo.</FieldError> : null}
        <Button type="submit" disabled={change.isPending} className="w-fit">
          Salvar situação
        </Button>
      </FieldGroup>
    </form>
  )
}
