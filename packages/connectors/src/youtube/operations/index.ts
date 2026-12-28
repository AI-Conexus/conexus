import { readsOf } from '@conexus/connector-sdk'
import { canais } from './canais.ts'
import { desempenho } from './desempenho.ts'
import { videos } from './videos.ts'

const ready = readsOf({ canais, videos, desempenho })

/** The ready reads, in order: what the connector declares as its `operations`. */
export const youtubeOperations = Object.values(ready)

/** The subjects and their labels; each has a part of the skill. */
export const youtubeSubjects = { canal: { 'pt-BR': 'Canal', en: 'Channel' } } as const
