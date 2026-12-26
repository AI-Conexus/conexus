import { ListTreeIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/button.tsx'
import { useSidebar } from '../../../components/ui/sidebar.tsx'
import { cn } from '../../../platform/cn.ts'

/**
 * On a phone, the way to the catalog's tree, which is in the drawer: a button with its words, or
 * with `icon` the mark alone beside a path, as the table page's capture draws it.
 */
export function TreeButton({ className, icon }: { className?: string; icon?: true }) {
  const { t } = useTranslation('copies')
  const { isMobile, setOpenMobile } = useSidebar()
  if (!isMobile) return null
  if (icon) {
    return (
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t('catalog.openTree')}
        className={cn('-my-xs shrink-0', className)}
        onClick={() => setOpenMobile(true)}
      >
        <ListTreeIcon aria-hidden="true" />
      </Button>
    )
  }
  return (
    <Button className={cn('w-full', className)} onClick={() => setOpenMobile(true)}>
      <ListTreeIcon aria-hidden="true" />
      {t('catalog.openTree')}
    </Button>
  )
}
