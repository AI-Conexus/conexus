import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { z } from 'zod'
import { PhoneTopContent } from '../../../../components/layouts/hub-layout.tsx'
import { PageHeader } from '../../../../components/page-header.tsx'
import { Preview } from '../../../../features/apps/components/preview/preview.tsx'
import { projectQuery } from '../../../../features/projects/api/queries.ts'
import { ProjectArea } from '../../../../features/projects/components/area.tsx'
import { enterProject, projectEntry } from '../../../../features/projects/utils/params.ts'
import { View } from '../../../../features/projects/utils/search.ts'
import { readOrNotFound } from '../../../../platform/hub.ts'

// The Prévia's view is in the address (web W18); a value that is not one of ours is the default.
// The address before step 20 kept Sobre, Versões and Quem usa o app under `?lens=project`
// and `?section=`: this schema still reads them, only for `beforeLoad` to take that address to the
// page that has them now.
const Search = z.object({
  lens: z.literal('project').optional().catch(undefined),
  section: z.enum(['about', 'versions', 'access']).optional().catch(undefined),
  view: View.optional().catch(undefined),
})

export const Route = createFileRoute('/_app/$company/projects/$project')({
  ...projectEntry,
  staticData: { sheet: 'fill' },
  validateSearch: Search,
  beforeLoad: async ({ context, params, search, location }) => {
    const entered = await enterProject({ context, params, location })
    if (search.lens !== 'project') return entered
    if (search.section === 'access') {
      throw redirect({
        to: '/$company/projects/$project/access',
        params,
        replace: true,
      })
    }
    throw redirect({
      to: '/$company/projects/$project/about',
      params,
      search: search.section === 'versions' ? { part: 'versions' } : {},
      replace: true,
    })
  },
  loader: ({ context }) =>
    readOrNotFound(context.queryClient.query(projectQuery(context.companyId, context.projectId))),
  component: ProjectPage,
})

function ProjectPage() {
  const { companyId, projectId } = Route.useRouteContext()
  const { project } = useSuspenseQuery(projectQuery(companyId, projectId)).data
  return (
    <div className="h-full min-h-0">
      <PhoneTopContent>
        <PageHeader className="flex-1 md:hidden" title={project.name} fullTitle={project.name} />
      </PhoneTopContent>
      <ProjectArea
        preview={(project, reloads, reload) => (
          <Preview project={project} reloads={reloads} onReload={reload} />
        )}
      />
    </div>
  )
}
