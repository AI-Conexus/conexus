// Each body the double sends, with every value invented (testing T29). Its `writtenFrom` says
// `documentation` until the real access records it, then `service`.
import { recordingsIn } from '@conexus/connector-sdk/recordings'

type Case =
  | 'conta'
  | 'troca'
  | 'renovacao'
  | 'canais'
  | 'videos'
  | 'desempenho'
  | 'recusa-chave-errada'
  | 'recusa-canal'
  | 'recusa-cota'
  | 'recusa-api-desligada'
  | 'recusa-codigo'
  | 'recusa-app'

export const recording = recordingsIn<Case>(import.meta.url)
