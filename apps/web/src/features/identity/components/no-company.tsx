import { useSuspenseQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { AuthLayout } from '../../../components/layouts/auth-layout.tsx'
import { EntryArtOf } from '../../../components/layouts/entry/entry-scene.ts'
import { List, Row, rowBody } from '../../../components/list.tsx'
import { PageHeader } from '../../../components/page-header.tsx'
import { myAppsQuery } from '../api/queries.ts'
import { SignOutButton } from './sign-out-button.tsx'

/**
 * "/" for a person in no company the Hub lets them open, who does not operate the Central: the apps
 * they use, if any (step 18, F1), else the plain statement.
 */
export function NoCompany() {
  const { t } = useTranslation('identity')
  const { apps } = useSuspenseQuery(myAppsQuery).data
  return (
    <AuthLayout>
      <EntryArtOf scene="support" state={apps.length === 0 ? 'base' : 'ok'} />
      {apps.length === 0 ? (
        <PageHeader title={t('noCompany.title')} />
      ) : (
        <>
          <PageHeader title={t('noCompany.yourApps')} />
          <div className="w-full">
            <List>
              {apps.map((app) => (
                <Row key={app.address}>
                  <a href={`https://${app.address}/`} className={rowBody({ kind: 'link' })}>
                    <span className="flex min-w-0 flex-col">
                      <span>{app.projectName}</span>
                      <span className="text-label text-text-2">{app.companyName}</span>
                    </span>
                  </a>
                </Row>
              ))}
            </List>
          </div>
        </>
      )}
      <SignOutButton />
    </AuthLayout>
  )
}
