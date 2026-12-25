import { readFileSync } from 'node:fs'
import { AccountRef, defineConnector, readSkill } from '@conexus/connector-sdk'
import { z } from 'zod'
import { GOOGLE_ORIGIN, googleLogin } from '../google.ts'
import { tables } from './account.ts'
import { googleDriveOperations, googleDriveSubjects } from './operations/index.ts'
import { planilhas } from './operations/planilhas.ts'
import { refusals } from './refusals.ts'
import { SPREADSHEET_TYPE } from './sheet.ts'

// developers.google.com/workspace/drive/api/reference/rest/v3/about/get: `fields` must be set.
// The permission id is the person's own in Drive; the address is the link's name.
const Person = z
  .object({ user: z.object({ permissionId: z.string().min(1), emailAddress: z.string().min(1) }) })
  .transform(({ user }) => ({ ref: AccountRef.parse(user.permissionId), label: user.emailAddress }))

export const googleDrive = defineConnector({
  id: 'google-drive',
  name: 'Google Drive',
  version: '1.0.0',
  origin: GOOGLE_ORIGIN,
  origins: { sheets: 'https://sheets.googleapis.com' },
  // EXCLUSIVE until a measurement shows a renewal of this grant ends no earlier key (0077).
  auth: googleLogin({
    scopes: ['https://www.googleapis.com/auth/drive.file'],
    credentialClass: 'EXCLUSIVE',
    picker: {
      mimeType: SPREADSHEET_TYPE,
      choose: { 'pt-BR': 'Escolher planilhas', en: 'Choose spreadsheets' },
      none: { 'pt-BR': 'Nenhuma planilha escolhida', en: 'No spreadsheet chosen' },
    },
  }),
  account: {
    kind: 'reported',
    exclusive: true,
    who: { path: '/drive/v3/about?fields=user(permissionId,emailAddress)', answer: Person },
  },
  category: { 'pt-BR': 'Arquivos', en: 'Files' },
  summary: {
    'pt-BR': 'As planilhas que você escolher no Google Drive da empresa, copiadas para o lago.',
    en: "The spreadsheets you choose in the company's Google Drive, copied to the lake.",
  },
  logo: readFileSync(new URL('./logo.svg', import.meta.url), 'utf8'),
  numbers: 'DOUBLE',
  perProject: 'many',
  // Sheets counts 60 reads a minute of each person, and 300 of the whole project.
  callLimit: { countedBy: 'ACCOUNT' },
  subjects: googleDriveSubjects,
  operations: googleDriveOperations,
  refusals,
  check: planilhas,
  skill: { written: readSkill(new URL('./skill/', import.meta.url)) },
  tables,
})
