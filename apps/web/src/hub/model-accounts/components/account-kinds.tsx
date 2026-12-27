import { SignInKind, setAccountKinds } from '@conexus/contracts'
import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { SeenNotice } from '../../../components/changed-notice.tsx'
import { SectionTitle } from '../../../components/list.tsx'
import { Checkbox } from '../../../components/ui/checkbox.tsx'
import { FieldError } from '../../../components/ui/field.tsx'
import { shownOnScreen, useEdit } from '../../../platform/use-edit.ts'
import { kindsQuery, sendKinds } from '../api/queries.ts'
import { KIND_NAMES, refusalText } from '../utils/accounts.ts'

const route = getRouteApi('/_app/operations/clients/$companyId')

/**
 * "Tipos de conta" of a client, for the operator: the API key is always open, and each sign-in
 * kind is a toggle that sends the final list of open kinds.
 */
export function AccountKinds() {
  const { t } = useTranslation('model-accounts')
  const { companyId } = route.useParams()
  const { kinds } = useSuspenseQuery(kindsQuery(companyId)).data
  const edit = useEdit(setAccountKinds, sendKinds, { params: { companyId } }, { kinds })
  const id = useId()
  // After a refusal the boxes wait for "Ver como está agora".
  const held = edit.write.isPending || edit.changed

  function toggle(kind: SignInKind) {
    const open = kinds.includes(kind) ? kinds.filter((one) => one !== kind) : [...kinds, kind]
    void edit
      .pick(
        'kinds',
        SignInKind.options.filter((one) => open.includes(one)),
      )
      .catch(shownOnScreen)
  }

  return (
    <section aria-label={t('kinds.title')} className="flex flex-col gap-lg">
      <SectionTitle>{t('kinds.title')}</SectionTitle>
      <ul className="flex flex-col gap-sm">
        <li>{t('kinds.alwaysOn', { api_key: KIND_NAMES.api_key })}</li>
        {SignInKind.options.map((kind) => (
          <li key={kind}>
            <div className="flex items-center gap-sm">
              <Checkbox
                id={`${id}-${kind}`}
                checked={kinds.includes(kind)}
                disabled={held}
                onCheckedChange={() => toggle(kind)}
              />
              <label htmlFor={`${id}-${kind}`}>{KIND_NAMES[kind]}</label>
            </div>
          </li>
        ))}
      </ul>
      {edit.changed ? (
        <SeenNotice error={edit.write.error} onSee={edit.reopen} />
      ) : (
        <FieldError>{edit.write.isError ? refusalText(edit.write.error) : undefined}</FieldError>
      )}
    </section>
  )
}
