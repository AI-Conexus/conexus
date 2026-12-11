import { createFileRoute, Outlet } from '@tanstack/react-router'
import { AuthLayout } from '../../components/layouts/auth-layout.tsx'

export const Route = createFileRoute('/_public')({ component: PublicLayout })

function PublicLayout() {
  return (
    <AuthLayout>
      <Outlet />
    </AuthLayout>
  )
}
