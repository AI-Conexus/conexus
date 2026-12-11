import type { CompanyId, ConversationStart, ModelDefault, Provider } from '@conexus/hub-api'
import { getRouteApi, Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { SettingsSection } from '../../../components/settings-section.tsx'
import { useAccountsView } from '../api/queries.ts'
import { choiceText, modelProviderName, START_SOURCE_TEXT } from '../utils/accounts.ts'
import { DefaultChoice } from './default-choice.tsx'

const route = getRouteApi('/_app/companies/$companyId_/settings/my-defaults')

type Start = ConversationStart | null

/** What a new conversation of the person begins on, and where that comes from. */
function StartLine(props: { start: Start; companyId: CompanyId }) {
  const { t } = useTranslation('model-accounts')
  if (props.start === null) {
    return (
      <p>
        {t('mine.noStart')}
        <Link
          to="/companies/$companyId/settings/model-accounts"
          params={{ companyId: props.companyId }}
          className="underline"
        >
          {t('mine.modelAccounts')}
        </Link>
      </p>
    )
  }
  return (
    <p>
      {t('mine.startsAt', {
        start: choiceText(props.start),
        value: START_SOURCE_TEXT[props.start.from],
      })}
    </p>
  )
}

function SkippedLine(props: {
  mine: ModelDefault | null
  company: ModelDefault | null
  start: Start
  providers: readonly Provider[]
}) {
  const { t } = useTranslation('model-accounts')
  const { mine, company, start } = props
  const wanted = mine ?? company
  if (wanted === null || start === null || start.from === (mine === null ? 'company' : 'mine')) {
    return null
  }
  const provider = modelProviderName(props.providers, wanted.model)
  return (
    <p className="text-text-2">
      {t('mine.skipped', { provider, value: START_SOURCE_TEXT[start.from] })}
    </p>
  )
}

/**
 * "Meus padrões": the model and reasoning the person's new conversations begin on, from the models
 * of the providers they have an account for; empty, it says how to connect one.
 */
export function MyDefaults() {
  const { t } = useTranslation('model-accounts')
  const { companyId } = route.useParams()
  const { defaults, choices, providers } = useAccountsView(companyId)
  return (
    <div className="flex flex-col gap-2xl">
      <SettingsSection
        id="start"
        title={t('newConversation')}
        description={t('mine.newConversationText')}
      >
        <StartLine start={defaults.start} companyId={companyId} />
        {defaults.mine === null && defaults.company !== null && (
          <p className="text-text-2">{t('mine.followsCompany')}</p>
        )}
        <SkippedLine
          mine={defaults.mine}
          company={defaults.company}
          start={defaults.start}
          providers={providers}
        />
        {defaults.start !== null && (
          <p className="flex flex-wrap items-baseline gap-x-md">
            <span className="min-w-0 break-words">
              {t('mine.usedFirst', {
                providers: modelProviderName(providers, defaults.start.model),
                account: defaults.start.account,
              })}
            </span>
            <Link
              to="/companies/$companyId/settings/model-accounts"
              params={{ companyId }}
              className="underline"
            >
              {t('mine.changeOrder')}
            </Link>
          </p>
        )}
      </SettingsSection>
      <SettingsSection id="default" title={t('mine.default')} description={t('mine.defaultText')}>
        <DefaultChoice
          companyId={companyId}
          scope="mine"
          defaults={defaults}
          providers={choices.mine}
          allProviders={providers}
          mayChange
        />
      </SettingsSection>
    </div>
  )
}
