import type { Config } from '../../platform/config.ts'
import type { Database } from '../../platform/database.ts'
import type { SendMail } from '../../platform/mail.ts'
import type { ProjectApps } from './project-apps.ts'
import { silent } from '../../platform/test-database.ts'
import { createIdentity } from './public.ts'
import type { RoleKit } from './roles.ts'
import { rolesFor } from './roles.ts'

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

/**
 * The kit the test Hub starts with, written out: three connectors, the door's reads and the
 * Financeiro subject among them, so a test never moves when the real kit grows (T6).
 */
export const TEST_KIT = [
  {
    id: 'sankhya',
    resource: 'connector_sankhya',
    operations: [
      ...SANKHYA_READS.map((id) => ({ id, class: 'read' })),
      { id: 'lancarPedido', class: 'write' },
    ],
  },
  {
    id: 'mercado-livre',
    resource: 'connector_mercado-livre',
    operations: [
      { id: 'anuncios', class: 'read' },
      { id: 'pedidos', class: 'read' },
      { id: 'perguntas', class: 'read' },
      { id: 'envio', class: 'read' },
      { id: 'notaFiscalDoPedido', class: 'read' },
    ],
  },
  {
    id: 'hubspot',
    resource: 'connector_hubspot',
    operations: [
      { id: 'contatos', class: 'read' },
      { id: 'empresas', class: 'read' },
      { id: 'negocios', class: 'read' },
      { id: 'notaNoContato', class: 'write' },
    ],
  },
] as const satisfies RoleKit
export const TEST_ROLES = rolesFor(TEST_KIT)

/** The identity a test Hub starts with: the test kit, and no log. */
export function testIdentity(deps: { database: Database; config: Config; sendMail: SendMail }) {
  return createIdentity({ ...deps, kit: TEST_KIT, log: silent })
}

/** A mail port for a test that builds the library alone and must send nothing. */
export const NO_MAIL: SendMail = async () => {
  throw new Error('this test sends no mail')
}

/** The apps port for a test that builds the library alone and never writes an invitation. */
export const NO_APPS = (): ProjectApps => {
  throw new Error('this test uses no apps')
}

/** The conversations port for a test that builds the library alone and never takes a person out. */
export const NO_RELEASE = (): never => {
  throw new Error('this test releases no conversations')
}

/** The person port for a test that builds the library alone and never takes an invitation's password. */
export const NO_PERSON = (): never => {
  throw new Error('this test makes no person with a password')
}
