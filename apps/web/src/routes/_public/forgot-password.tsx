import { createFileRoute } from '@tanstack/react-router'
import { ForgotPasswordForm } from '../../features/identity/components/forgot-password-form.tsx'

export const Route = createFileRoute('/_public/forgot-password')({
  component: ForgotPasswordForm,
})
