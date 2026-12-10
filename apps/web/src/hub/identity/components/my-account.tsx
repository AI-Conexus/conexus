import { useSuspenseQuery } from '@tanstack/react-query'
import { Fact } from '../../../components/fact.tsx'
import { SettingsSection } from '../../../components/settings-section.tsx'
import { sessionQuery } from '../api/queries.ts'

/** "Minha conta": who the person is in Conexus. The Hub has no write for the name yet. */
export function MyAccount() {
  const { data } = useSuspenseQuery(sessionQuery)
  if (data.state !== 'SIGNED_IN') return null
  const { person } = data
  return (
    <SettingsSection
      id="profile"
      title="Perfil"
      description="Como você aparece para as pessoas da empresa."
    >
      <dl className="flex flex-col">
        <Fact label="Nome">{person.name}</Fact>
        <Fact label="E-mail">{person.email}</Fact>
      </dl>
    </SettingsSection>
  )
}
