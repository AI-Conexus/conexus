import type { ComponentProps } from 'react'
import { DatabaseLinkDialog } from './database-link.tsx'
import { LinkDialog } from './link-dialog.tsx'
import { LinkWindow } from './link-window.tsx'

/** The window that links `entry`: the database's, a dialog for a trip to the provider, or the keys' window. */
export function Linking(props: ComponentProps<typeof LinkDialog>) {
  if (props.entry.database !== null) return <DatabaseLinkDialog {...props} />
  return props.entry.auth === 'oauth2_code' ? <LinkDialog {...props} /> : <LinkWindow {...props} />
}
