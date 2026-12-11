import type { Project } from '@conexus/hub-api'
import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../../../components/page-header.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { Separator } from '../../../components/ui/separator.tsx'
import { cn } from '../../../platform/cn.ts'
import { useIsMobile } from '../../../platform/use-mobile.ts'
import { Publish } from '../../apps/components/publish.tsx'
import { projectQuery } from '../api/queries.ts'

const route = getRouteApi('/_app/companies/$companyId/projects/$projectId')

/**
 * The big region of the Construir: the top line with the app's version, **Abrir app** and
 * **Publicar** (the name is at the head of the sidebar), and below it the Prévia, which the route
 * hands in. Before the first app there is no top line.
 */
export function ProjectArea(props: {
  preview: (project: Project, reloads: number, reload: () => void) => ReactNode
}) {
  const { t } = useTranslation('projects')
  const { companyId, projectId } = route.useParams()
  const { project } = useSuspenseQuery(projectQuery(companyId, projectId)).data
  const [reloads, setReloads] = useState(0)
  function reload() {
    setReloads((count) => count + 1)
  }
  const { address, appVersion, publishedVersion } = project
  const [stale, setStale] = useState<string>()
  const isMobile = useIsMobile()
  return (
    <div className="flex h-full flex-col">
      <PageHeader className="sr-only max-md:hidden" title={project.name} fullTitle={project.name} />
      {appVersion !== null && (
        <>
          <div className="flex h-12 items-center justify-end gap-sm px-md max-md:h-auto max-md:px-sm">
            <Badge
              tone={appVersion === publishedVersion ? 'success' : 'neutral'}
              className="max-md:sr-only"
            >
              {appVersion === publishedVersion
                ? t('area.versionPublished', { appVersion })
                : t('area.versionUnpublished', { appVersion })}
            </Badge>
            {address !== null && publishedVersion !== null && !isMobile && (
              <a
                href={`https://${address}/`}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants()}
              >
                {t('openApp')}
              </a>
            )}
            {appVersion !== publishedVersion && (
              <Publish
                companyId={companyId}
                projectId={projectId}
                number={appVersion}
                place="area"
                project={project}
                onChanged={setStale}
              />
            )}
          </div>
          {/* On a phone the bar holds only Publicar: with nothing to publish it has no line. */}
          <Separator className={cn(appVersion === publishedVersion && 'max-md:hidden')} />
        </>
      )}
      {stale !== undefined && (
        <>
          <Alert tone="danger" className="px-md py-xs">
            {stale}
          </Alert>
          <Separator />
        </>
      )}
      <div className="min-h-0 flex-1">{props.preview(project, reloads, reload)}</div>
    </div>
  )
}
