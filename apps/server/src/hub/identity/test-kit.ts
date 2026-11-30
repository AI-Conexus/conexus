import type { Config } from '../../platform/config.ts'
import type { Database } from '../../platform/database.ts'
import type { SendMail } from '../../platform/mail.ts'
import { silent } from '../../platform/test-database.ts'
import type { ProjectApps } from './project-apps.ts'
import { createIdentity } from './public.ts'

/** The typed reads of the Sankhya kit, written out so the kit may grow and no test moves (T6). */
export const SANKHYA_READS = [
  'consultar',
  'carregar',
  'empresas',
  'clientes',
  'vendedores',
  'tiposOperacao',
  'naturezas',
  'centrosResultado',
  'buscarParceiros',
  'buscarVendedores',
  'produtos',
  'gruposProduto',
  'buscarProdutos',
  'pedidos',
  'notasFiscais',
  'notaFiscal',
  'devolucoes',
  'notasCanceladas',
  'estoque',
  'estoqueDoProduto',
  'locaisEstoque',
  'estoqueDosProdutos',
  'contasAReceber',
  'contasAPagar',
  'tiposPagamento',
  'precosDoProduto',
  'precosDaTabela',
  'transportadoras',
  'ordensCarga',
] as const

/** The identity a test Hub starts with, with no log. */
export function testIdentity(deps: { database: Database; config: Config; sendMail: SendMail }) {
  return createIdentity({ ...deps, log: silent })
}

/** A mail port for a test that builds the library alone and must send nothing. */
export const NO_MAIL: SendMail = async () => {
  throw new Error('this test sends no mail')
}

/** The apps port for a test that builds the library alone and never writes an invitation. */
export function NO_APPS(): ProjectApps {
  throw new Error('this test uses no apps')
}

/** The conversations port for a test that builds the library alone and never takes a person out. */
export function NO_RELEASE(): never {
  throw new Error('this test releases no conversations')
}

/** The person port for a test that builds the library alone and never takes an invitation's password. */
export function NO_PERSON(): never {
  throw new Error('this test makes no person with a password')
}
