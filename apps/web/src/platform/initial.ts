import { getRouteApi } from '@tanstack/react-router'
import { i18n } from './i18n.ts'

type InitialAction = { to: '/login' | '/'; label: string }

export function initialActionOf(session: { state: 'SIGNED_IN' | 'SIGNED_OUT' }): InitialAction {
  return session.state === 'SIGNED_OUT'
    ? { to: '/login', label: i18n.t('actions.signIn') }
    : { to: '/', label: i18n.t('actions.backHome') }
}

export function useInitialAction() {
  return getRouteApi('__root__').useRouteContext().initial
}
