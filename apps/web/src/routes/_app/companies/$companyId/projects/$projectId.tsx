import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { z } from 'zod'
import { Preview } from '../../../../../hub/apps/preview/preview.tsx'
import { ProjectArea } from '../../../../../hub/projects/area.tsx'
import { projectParams } from '../../../../../hub/projects/params.ts'
import { projectQuery } from '../../../../../hub/projects/queries.ts'
import { View } from '../../../../../hub/projects/search.ts'
import { readOrNotFound } from '../../../../../platform/hub.ts'
import { PhoneTopContent } from '../../../../../ui/frame.tsx'
import { PageHeader } from '../../../../../ui/page-header.tsx'

// The Prévia's view is in the address (web W18); a value that is not one of ours is the default.
// The address before step 20 kept Sobre, Versões and Quem usa o app under `?lens=project`
// and `?section=`: this schema still reads them, only for `beforeLoad` to take that address to the
// page that has them now.
const Search = z.object({
  lens: z.literal('project').optional().catch(undefined),
  section: z.enum(['about', 'versions', 'access']).optional().catch(undefined),
  view: View.optional().catch(undefined),
})

export const Route = createFileRoute('/_app/companies/$companyId/projects/$projectId')({
  params: projectParams,
  validateSearch: Search,
  beforeLoad: ({ params, search }) => {
    if (search.lens !== 'project') return
    if (search.section === 'access') {
      throw redirect({
        to: '/companies/$companyId/projects/$projectId/access',
        params,
        replace: true,
      })
    }
    throw redirect({
      to: '/companies/$companyId/projects/$projectId/about',
      params,
      search: search.section === 'versions' ? { part: 'versions' } : {},
      replace: true,
    })
  },
  loader: ({ context, params }) =>
    readOrNotFound(context.queryClient.query(projectQuery(params.companyId, params.projectId))),
  component: ProjectPage,
})

function ProjectPage() {
  const { companyId, projectId } = Route.useParams()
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
