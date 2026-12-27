import { getStatus, listCompanies, listMyApps } from '@conexus/contracts'
import type { Replies } from './layout-harness.ts'
import { ok, sessionReply } from './layout-harness.ts'
import { ANA } from './src/platform/fixtures.ts'

export const SIGNED_OUT: Replies = {
  'GET /api/auth/get-session': sessionReply(undefined),
}

export const SIGNED_IN: Replies = {
  'GET /api/auth/get-session': sessionReply(ANA),
  'GET /api/status': ok(getStatus, {
    version: 'v0.3.0',
    lastStart: { state: 'NONE' },
    previousStart: { state: 'NONE' },
  }),
  // The router preloads Início on focus (defaultPreload: 'intent').
  'GET /api/companies': ok(listCompanies, {
    companies: [],
    mayOperate: false,
    next: { kind: 'END' },
  }),
  // "Seus apps" for a person in no company reads their apps.
  'GET /api/apps': ok(listMyApps, { apps: [] }),
}
