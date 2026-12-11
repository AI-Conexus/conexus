import { listCompanyAppAccess, listMembers } from '@conexus/hub-api'
import { createFileRoute } from '@tanstack/react-router'
import { UsersIcon } from 'lucide-react'
import { z } from 'zod'
import {
  companyAppAccessQuery,
  companyQuery,
  libraryInvitationsQuery,
  membersQuery,
} from '../../../../../hub/identity/api/queries.ts'
import { People } from '../../../../../hub/identity/components/people.tsx'
import { readOrNotFound } from '../../../../../platform/hub.ts'
import { i18n } from '../../../../../platform/i18n.ts'

const Search = z.object({
  members: listMembers.input.query.shape.page.catch(undefined),
  apps: listCompanyAppAccess.input.query.shape.page.catch(undefined),
})

export const Route = createFileRoute('/_app/companies/$companyId_/settings/people')({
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
  loader: async ({ context, params, deps }) => {
    const { queryClient } = context
    const company = await readOrNotFound(queryClient.query(companyQuery(params.companyId)))
    await readOrNotFound(
      Promise.all([
        queryClient.query(membersQuery(params.companyId, deps.members)),
        ...(company.may.manageCompanyAppAccess
          ? [queryClient.query(companyAppAccessQuery(params.companyId, deps.apps))]
          : []),
        ...(company.mayInviteAs.length > 0
          ? [queryClient.query(libraryInvitationsQuery(params.companyId))]
          : []),
      ]),
    )
  },
  component: People,
})
