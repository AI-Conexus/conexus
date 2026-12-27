import { useTranslation } from 'react-i18next'
import { ConexusMark } from '../../../../brand/mark.tsx'

/** The Prévia of a Projeto before its first app. */
export function Stage() {
  const { t } = useTranslation('apps')
  return (
    <div className="grid h-full place-items-center p-lg text-center">
      <div className="flex max-w-message flex-col items-center gap-md">
        <ConexusMark size={48} />
        <p className="text-text-2">{t('preview.none')}</p>
      </div>
    </div>
  )
}
