import { ListTreeIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/button.tsx'
import { useSidebar } from '../../../components/ui/sidebar.tsx'
import { cn } from '../../../platform/cn.ts'

/** On a phone, the way to the catalog's tree, which is in the drawer. */
export function TreeButton({ className }: { className?: string }) {
  const { t } = useTranslation('copies')
  const { isMobile, setOpenMobile } = useSidebar()
  if (!isMobile) return null
  return (
    <Button className={cn('w-full', className)} onClick={() => setOpenMobile(true)}>
      <ListTreeIcon aria-hidden="true" />
      {t('catalog.openTree')}
    </Button>
  )
}
