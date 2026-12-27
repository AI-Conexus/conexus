import { listCompanyAppAccess, listMembers } from '@conexus/contracts'
import { createFileRoute } from '@tanstack/react-router'
import { UsersIcon } from 'lucide-react'
import { z } from 'zod'
import {
  companyAppAccessQuery,
  companyQuery,
  libraryInvitationsQuery,
  membersQuery,
} from '../../../../features/identity/api/queries.ts'
import { People } from '../../../../features/identity/components/people.tsx'
import { readOrNotFound } from '../../../../platform/hub.ts'
import { i18n } from '../../../../platform/i18n.ts'

const Search = z.object({
  members: listMembers.input.query.shape.page.catch(undefined),
  apps: listCompanyAppAccess.input.query.shape.page.catch(undefined),
})

export const Route = createFileRoute('/_app/$company/settings/people')({
  staticData: {
    section: {
      group: 'company',
      label: i18n.t('identity:people.sectionTitle'),
      icon: UsersIcon,
      summary: i18n.t('identity:people.sectionText'),
      order: 20,
      keywords: ['convite', 'convidar', 'membro', 'administrador', 'equipe'],
    },
  },
  validateSearch: Search,
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    const { queryClient } = context
    const company = await readOrNotFound(queryClient.query(companyQuery(context.companyId)))
    await readOrNotFound(
      Promise.all([
        queryClient.query(membersQuery(context.companyId, deps.members)),
        ...(company.may.manageCompanyAppAccess
          ? [queryClient.query(companyAppAccessQuery(context.companyId, deps.apps))]
          : []),
        ...(company.mayInviteAs.length > 0
          ? [queryClient.query(libraryInvitationsQuery(context.companyId))]
          : []),
      ]),
    )
  },
  component: People,
})
