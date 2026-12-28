import { readFileSync } from 'node:fs'
import { defineConnector, readSkill } from '@conexus/connector-sdk'
import { GOOGLE_ORIGIN, googleLogin, googleWho } from '../google.ts'
import { tables } from './account.ts'
import { canais } from './operations/canais.ts'
import { youtubeOperations, youtubeSubjects } from './operations/index.ts'
import { refusals } from './refusals.ts'

export const youtube = defineConnector({
  id: 'youtube',
  name: 'YouTube',
  version: '1.0.0',
  origin: GOOGLE_ORIGIN,
  origins: {
    dados: 'https://youtube.googleapis.com',
    relatorios: 'https://youtubeanalytics.googleapis.com',
  },
  // EXCLUSIVE until a measurement shows a renewal of this grant ends no earlier key (0077).
  // developers.google.com/youtube/analytics/reference/reports/query: the read scopes, no money one.
  auth: googleLogin({
    scopes: [
      'https://www.googleapis.com/auth/youtube.readonly',
      'https://www.googleapis.com/auth/yt-analytics.readonly',
    ],
    credentialClass: 'EXCLUSIVE',
  }),
  account: { kind: 'reported', exclusive: true, who: googleWho },
  category: 'marketing',
  summary: {
    'pt-BR': 'Como o canal da empresa no YouTube está indo: visualizações, inscritos e vídeos.',
    en: "How the company's YouTube channel is doing: views, subscribers and videos.",
  },
  logo: readFileSync(new URL('./logo.svg', import.meta.url), 'utf8'),
  numbers: 'DOUBLE',
  perProject: 'many',
  // developers.google.com/youtube/v3/determine_quota_cost: 10,000 units a day of each Google project.
  callLimit: { countedBy: 'APP' },
  subjects: youtubeSubjects,
  operations: youtubeOperations,
  refusals,
  check: canais,
  skill: { written: readSkill(new URL('./skill/', import.meta.url)) },
  tables,
})
