import { listProjects } from '@conexus/hub-api'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { projectsQuery } from '../../../../../hub/projects/api/queries.ts'
import { Projects } from '../../../../../hub/projects/components/projects.tsx'
import { readOrNotFound } from '../../../../../platform/hub.ts'
import { i18n } from '../../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/companies/$companyId/projects/')({
  staticData: { place: i18n.t('projects:allProjects') },
  validateSearch: listProjects.input.query
    .extend({ notice: z.literal('deleted').optional().catch(undefined) })
    .catch({}),
  loaderDeps: ({ search }) => ({ page: search.page }),
  loader: ({ context, params, deps }) =>
    readOrNotFound(context.queryClient.query(projectsQuery(params.companyId, deps.page))),
  component: Projects,
})
