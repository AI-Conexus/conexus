import { readFileSync } from 'node:fs'
import { defineConnector, readSkill } from '@conexus/connector-sdk'
import { GOOGLE_ORIGIN, googleLogin, googleWho } from '../google.ts'
import { tables } from './copy-tables.ts'
import { eventos } from './operations/eventos.ts'
import { googleAgendaOperations, googleAgendaSubjects } from './operations/index.ts'
import { refusals } from './refusals.ts'

export const googleAgenda = defineConnector({
  id: 'google-agenda',
  name: 'Agenda Google',
  version: '1.0.0',
  origin: GOOGLE_ORIGIN,
  // Measured on 2026-12-07 (#1852): a renewal ends no earlier access key.
  auth: googleLogin({
    scopes: ['https://www.googleapis.com/auth/calendar.events.readonly'],
    credentialClass: 'SHAREABLE',
  }),
  account: {
    kind: 'reported',
    exclusive: true,
    who: googleWho,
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
