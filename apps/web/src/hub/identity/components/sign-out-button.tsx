import { useTranslation } from 'react-i18next'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { useSignOut } from '../utils/sign-out.ts'

/** "Sair do Conexus" as a button, for a page with no account menu; a failure says why beside it. */
export function SignOutButton() {
  const { t } = useTranslation('identity')
  const signOut = useSignOut()
  return (
    <>
      {signOut.error !== undefined && <Alert tone="danger">{sentenceOf(signOut.error)}</Alert>}
      <Button variant="ghost" disabled={signOut.pending} onClick={signOut.leave}>
        {signOut.pending ? t('signingOut') : t('signOut')}
      </Button>
    </>
  )
}
