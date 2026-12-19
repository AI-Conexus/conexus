import { readFileSync } from 'node:fs'
import { defineConnector, readSkill } from '@conexus/connector-sdk'
import { GOOGLE_ORIGIN, googleLogin, googleWho } from '../google.ts'
import { gmailOperations, gmailSubjects } from './operations/index.ts'
import { rotulos } from './operations/rotulos.ts'
import { refusals } from './refusals.ts'

export const gmail = defineConnector({
  id: 'gmail',
  name: 'Gmail',
  version: '1.0.0',
  origin: GOOGLE_ORIGIN,
  // The session of 2026-12-19 (#2217) measured that a renewal ends no earlier key; the class turns
  // `SHAREABLE` with the copy's tables (U6), where the measure is quoted. Until then nothing copies.
  auth: googleLogin({
    scopes: ['https://www.googleapis.com/auth/gmail.readonly'],
    credentialClass: 'EXCLUSIVE',
  }),
  account: {
    kind: 'reported',
    exclusive: true,
    who: googleWho,
  },
  category: { 'pt-BR': 'E-mail', en: 'Email' },
  summary: {
    'pt-BR': 'O e-mail da empresa no Google: as mensagens e os rótulos, copiados para o lago.',
    en: "The company's Google mail: messages and labels, copied to the lake.",
  },
  logo: readFileSync(new URL('./logo.svg', import.meta.url), 'utf8'),
  numbers: 'DOUBLE',
  perProject: 'many',
  // One Google Cloud project serves every company, but the mail quota is counted per user.
  callLimit: { countedBy: 'ACCOUNT' },
  subjects: gmailSubjects,
  operations: gmailOperations,
  refusals,
  check: rotulos,
  skill: { written: readSkill(new URL('./skill/', import.meta.url)) },
})
