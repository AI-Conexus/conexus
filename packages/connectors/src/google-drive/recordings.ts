// Each body the double sends, with every value invented (testing T29). Its `writtenFrom` says
// `documentation` until the real access records it, then `service`.
import { recordingsIn } from '@conexus/connector-sdk/recordings'

type Case =
  | 'conta'
  | 'troca'
  | 'renovacao'
  | 'planilhas'
  | 'abas-precos'
  | 'abas-clientes'
  | 'grade-precos'
  | 'grade-clientes'
  | 'grade-antigos'
  | 'recusa-chave-errada'
  | 'recusa-sem-escopo'
  | 'recusa-sem-escopo-sheets'
  | 'recusa-api-desligada'
  | 'recusa-arquivo'
  | 'recusa-codigo'
  | 'recusa-app'

export const recording = recordingsIn<Case>(import.meta.url)
