import { listProjects } from '@conexus/contracts'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { projectsQuery } from '../../../../features/projects/api/queries.ts'
import { Projects } from '../../../../features/projects/components/projects.tsx'
import { readOrNotFound } from '../../../../platform/hub.ts'
import { i18n } from '../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/$company/projects/')({
  staticData: { place: i18n.t('projects:allProjects') },
  validateSearch: listProjects.input.query
    .extend({ notice: z.literal('deleted').optional().catch(undefined) })
    .catch({}),
  loaderDeps: ({ search }) => ({ page: search.page }),
  loader: ({ context, deps }) =>
    readOrNotFound(context.queryClient.query(projectsQuery(context.companyId, deps.page))),
  component: Projects,
})
