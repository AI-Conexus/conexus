import { createFileRoute } from '@tanstack/react-router'
import { RegisterClientForm } from '../../../../hub/operations/components/register-client-form.tsx'

export const Route = createFileRoute('/_app/operations/clients/new')({
  staticData: { place: 'Cadastrar cliente' },
  component: RegisterClientForm,
})
