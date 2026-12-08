import type { Project } from '@conexus/hub-api'
import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { ExternalLinkIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { Alert } from '../../ui/alert.tsx'
import { Badge } from '../../ui/badge.tsx'
import { buttonVariants } from '../../ui/button.tsx'
import { PageTitle } from '../../ui/list.tsx'
import { useIsMobile } from '../../ui/use-mobile.ts'
import { Publish } from '../apps/public.ts'
import { projectQuery } from './queries.ts'

const route = getRouteApi('/_app/companies/$companyId/projects/$projectId')

/**
 * The big region of the Construir: the top line with the app's version, **Abrir app** and
 * **Publicar** (the name is at the head of the sidebar), and below it the Prévia, which the route
 * hands in. Before the first app there is no top line.
 */
export function ProjectArea(props: {
  preview: (project: Project, reloads: number, reload: () => void) => ReactNode
}) {
  const { companyId, projectId } = route.useParams()
  const { project } = useSuspenseQuery(projectQuery(companyId, projectId)).data
  const [reloads, setReloads] = useState(0)
  function reload() {
    setReloads((count) => count + 1)
  }
  const { address, appVersion, publishedVersion } = project
  const live = address !== null && appVersion !== null
  const [stale, setStale] = useState<string>()
  const isMobile = useIsMobile()
  return (
    <div className="flex h-full flex-col">
      <PageTitle className="sr-only max-md:hidden" title={project.name}>
        {project.name}
      </PageTitle>
      {appVersion !== null && (
        <div className="flex h-12 items-center justify-end gap-sm border-b border-line px-md max-md:h-auto max-md:px-sm max-md:not-has-[a,button]:border-0">
          <Badge
            tone={appVersion === publishedVersion ? 'success' : 'neutral'}
            className="max-md:sr-only"
          >
            Versão {appVersion} · {appVersion === publishedVersion ? 'publicada' : 'não publicada'}
          </Badge>
          {address !== null && publishedVersion !== null && !(live && isMobile) && (
            <a
              href={`https://${address}/`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Abrir app"
              className={buttonVariants({ phoneIcon: true })}
            >
              <ExternalLinkIcon className="md:hidden" aria-hidden="true" />
              <span className="max-md:hidden">Abrir app</span>
            </a>
          )}
          {appVersion !== publishedVersion && (
            <Publish
              companyId={companyId}
              projectId={projectId}
              number={appVersion}
              label="Publicar"
              project={project}
              onChanged={setStale}
            />
          )}
        </div>
      )}
      {stale !== undefined && (
        <Alert tone="danger" className="border-b border-line px-md py-xs">
          {stale}
        </Alert>
      )}
      <div className="min-h-0 flex-1">{props.preview(project, reloads, reload)}</div>
    </div>
  )
}
