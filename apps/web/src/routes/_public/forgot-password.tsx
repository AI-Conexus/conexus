import { createFileRoute } from '@tanstack/react-router'
import { ForgotPasswordForm } from '../../hub/identity/components/forgot-password-form.tsx'

export const Route = createFileRoute('/_public/forgot-password')({
  component: ForgotPasswordForm,
})
