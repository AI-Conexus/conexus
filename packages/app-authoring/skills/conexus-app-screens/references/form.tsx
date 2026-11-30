// In the app: src/routes/novo-chamado.tsx
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Controller, useForm } from 'react-hook-form'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Textarea } from '@/components/ui/textarea'
import { toast } from '@/components/ui/toast'
import { createTicket, NewTicket } from '@/data/tickets'

const PRIORITIES = [
  { value: 'low', label: 'Pode esperar' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'Impede o trabalho' },
] as const satisfies ReadonlyArray<{ value: NewTicket['priority']; label: string }>

export function NewTicketScreen() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  // The data module's own Zod checks the form, so the screen and the data hold the same limits.
  const form = useForm<NewTicket>({
    resolver: zodResolver(NewTicket),
    defaultValues: { subject: '', description: '', priority: 'normal' },
  })
  const save = useMutation({
    mutationFn: createTicket,
    onSuccess: async ({ id }) => {
      await queryClient.invalidateQueries()
      toast.add({ title: 'Chamado aberto', type: 'success' })
      await navigate({ to: '/chamados/$id', params: { id: String(id) } })
    },
  })

  return (
    <section className="max-w-xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Abrir chamado</h1>
        <p className="text-sm text-muted-foreground">
          Dados de exemplo: o chamado some quando a página recarrega.
        </p>
      </div>
      <form onSubmit={form.handleSubmit((values) => save.mutate(values))} noValidate>
        <FieldGroup>
          <Field data-invalid={Boolean(form.formState.errors.subject)}>
            <FieldLabel htmlFor="subject">O que precisa de reparo</FieldLabel>
            <Input
              id="subject"
              aria-invalid={Boolean(form.formState.errors.subject)}
              {...form.register('subject')}
            />
            <FieldError errors={[form.formState.errors.subject]} />
          </Field>
          <Field data-invalid={Boolean(form.formState.errors.description)}>
            <FieldLabel htmlFor="description">Detalhes</FieldLabel>
            <Textarea id="description" rows={4} {...form.register('description')} />
            <FieldDescription>Onde fica e desde quando acontece.</FieldDescription>
            <FieldError errors={[form.formState.errors.description]} />
          </Field>
          <Controller
            control={form.control}
            name="priority"
            render={({ field }) => (
              <Field>
                <FieldLabel>Urgência</FieldLabel>
                <RadioGroup value={field.value} onValueChange={field.onChange}>
                  {PRIORITIES.map((priority) => (
                    <div key={priority.value} className="flex items-center gap-2 text-sm">
                      <RadioGroupItem id={`priority-${priority.value}`} value={priority.value} />
                      <label htmlFor={`priority-${priority.value}`}>{priority.label}</label>
                    </div>
                  ))}
                </RadioGroup>
              </Field>
            )}
          />
          {save.isError ? <FieldError>Não foi possível abrir. Tente de novo.</FieldError> : null}
          <Button type="submit" disabled={save.isPending} className="w-fit">
            Abrir chamado
          </Button>
        </FieldGroup>
      </form>
    </section>
  )
}
