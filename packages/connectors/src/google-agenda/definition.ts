import { readFileSync } from 'node:fs'
import {
  AccountRef,
  defineConnector,
  oauth2Code,
  readSkill,
  rfc6749Answer,
} from '@conexus/connector-sdk'
import { z } from 'zod'
import { tables } from './copy-tables.ts'
import { eventos } from './operations/eventos.ts'
import { googleAgendaOperations, googleAgendaSubjects } from './operations/index.ts'
import { refusals } from './refusals.ts'

// An address is no `AccountRef`, so the account is Google's own id and the address is its name.
const Person = z
  .object({ sub: z.string().min(1), email: z.string().min(1) })
  .transform(({ sub, email }) => ({ ref: AccountRef.parse(sub), label: email }))

export const googleAgenda = defineConnector({
  id: 'google-agenda',
  name: 'Agenda Google',
  version: '1.0.0',
  origin: 'https://www.googleapis.com',
  // developers.google.com/identity/protocols/oauth2/web-server. `access_type=offline` asks for the
  // renewal key, and `prompt=consent` makes Google send one again on a second login. Google's own
  // revoke call carries the token in a form, which the core has no shape for: Desligar forgets the keys.
  auth: oauth2Code({
    // Measured on 2026-12-07 (#1852): a renewal ends no earlier access key.
    credentialClass: 'SHAREABLE',
    app: { from: 'installation' },
    authorize: {
      url: 'https://accounts.google.com/o/oauth2/v2/auth',
      pkce: 'S256',
      params: {
        access_type: 'offline',
        prompt: 'consent',
        // `openid email` only so the Hub learns whose account it is.
        scope: 'openid email https://www.googleapis.com/auth/calendar.events.readonly',
      },
    },
    token: { origin: 'https://oauth2.googleapis.com', path: '/token' },
    answer: rfc6749Answer,
    refusals: { grant: ['invalid_grant'], app: ['invalid_client'] },
  }),
  account: {
    kind: 'reported',
    exclusive: true,
    who: { path: '/oauth2/v3/userinfo', answer: Person },
  },
  category: { 'pt-BR': 'Agenda', en: 'Calendar' },
  summary: {
    'pt-BR': 'A agenda da empresa no Google: os eventos, com datas, local e situação.',
    en: 'The company calendar on Google: events, with dates, location and status.',
  },
  logo: readFileSync(new URL('./logo.svg', import.meta.url), 'utf8'),
  numbers: 'DOUBLE',
  perProject: 'many',
  // One Google Cloud project serves every company of the installation.
  callLimit: { countedBy: 'APP' },
  subjects: googleAgendaSubjects,
  operations: googleAgendaOperations,
  refusals,
  check: eventos,
  skill: { written: readSkill(new URL('./skill/', import.meta.url)) },
  tables,
})
