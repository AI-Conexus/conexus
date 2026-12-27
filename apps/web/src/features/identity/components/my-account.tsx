import { useSuspenseQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Fact } from '../../../components/fact.tsx'
import { SettingsSection } from '../../../components/settings-section.tsx'
import { sessionQuery } from '../api/queries.ts'

/** "Minha conta": who the person is in Conexus. The Hub has no write for the name yet. */
export function MyAccount() {
  const { t } = useTranslation('identity')
  const { data } = useSuspenseQuery(sessionQuery)
  if (data.state !== 'SIGNED_IN') return null
  const { person } = data
  return (
    <SettingsSection
      id="profile"
      title={t('account.profile')}
      description={t('account.profileText')}
    >
      <dl className="flex flex-col">
        <Fact label={t('name')}>{person.name}</Fact>
        <Fact label={t('email')}>{person.email}</Fact>
      </dl>
    </SettingsSection>
  )
}
