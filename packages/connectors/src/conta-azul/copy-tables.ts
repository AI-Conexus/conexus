// The tables of card #2245 that the kit copies today, each read whole on every round. The four that
// read by change date or by a detail per key (receivables, payables, installments with their
// payments, and items of a sale) wait for the windows and the detail of PR 2229 (#2224, #2225).
import type { DeclaredColumn, LocalizedText, TableColumnType } from '@conexus/connector-sdk'
import { defineTables } from '@conexus/connector-sdk'

function column(
  name: string,
  type: TableColumnType,
  description: LocalizedText,
  path = name,
): DeclaredColumn {
  return { name, type, path, description }
}

function ID(what: LocalizedText): DeclaredColumn {
  return column('id', 'text', what)
}

/**
 * A table of a list read whole: no Conta Azul page promises its change date is filled on every create
 * and edit, and a small company's list is far under 200 calls of up to 1000 rows (lake.md, "Read it
 * whole or by date"). A record deleted in Conta Azul leaves at the next whole read.
 */
function whole(spec: {
  name: string
  operation: string
  group: 'financeiro' | 'vendas' | 'cadastros'
  label: LocalizedText
  description: LocalizedText
  columns: DeclaredColumn[]
}) {
  const { operation, columns, ...rest } = spec
  return {
    ...rest,
    source: { kind: 'OPERATION' as const, operation, input: {} },
    key: ['id'],
    mode: { kind: 'FULL' as const },
    deletes: { kind: 'WHOLE_READ' as const },
    history: false,
    columns: { kind: 'DECLARED' as const, columns },
  }
}

const ACTIVE = column('ativo', 'boolean', { 'pt-BR': 'Se está ativo', en: 'Whether it is active' })

const pessoas = whole({
  name: 'pessoas',
  operation: 'pessoas',
  group: 'cadastros',
  label: { 'pt-BR': 'Pessoas', en: 'People' },
  description: {
    'pt-BR':
      'Cada cliente, fornecedor e transportadora cadastrado, com documento, contato e perfis.',
    en: 'Each registered customer, supplier and carrier, with document, contact and profiles.',
  },
  columns: [
    ID({ 'pt-BR': 'O id da pessoa no Conta Azul', en: 'The person id in Conta Azul' }),
    column('nome', 'text', { 'pt-BR': 'O nome', en: 'The name' }),
    column('tipo_pessoa', 'text', {
      'pt-BR': 'Física, jurídica ou estrangeira',
      en: 'Individual, company or foreign',
    }),
    column('documento', 'text', { 'pt-BR': 'O CPF ou o CNPJ', en: 'The CPF or CNPJ' }),
    column('email', 'text', { 'pt-BR': 'O e-mail', en: 'The e-mail' }),
    column('telefone', 'text', { 'pt-BR': 'O telefone', en: 'The phone' }),
    column('perfis', 'json', {
      'pt-BR': 'Os perfis: cliente, fornecedor, transportadora',
      en: 'The profiles: customer, supplier, carrier',
    }),
    column('endereco', 'json', { 'pt-BR': 'O endereço', en: 'The address' }),
    ACTIVE,
    column('id_legado', 'bigint', {
      'pt-BR': 'O id na versão anterior da API',
      en: 'The id in the earlier API',
    }),
    column('data_criacao', 'timestamp', { 'pt-BR': 'A criação', en: 'The creation' }),
    column('data_alteracao', 'timestamp', { 'pt-BR': 'A última alteração', en: 'The last change' }),
  ],
})

const produtos = whole({
  name: 'produtos',
  operation: 'produtos',
  group: 'cadastros',
  label: { 'pt-BR': 'Produtos', en: 'Products' },
  description: {
    'pt-BR':
      'Cada produto, com código, EAN, preço de venda, custo médio, saldo em estoque e variações.',
    en: 'Each product, with code, EAN, sale price, average cost, stock balance and variations.',
  },
  columns: [
    ID({ 'pt-BR': 'O id do produto no Conta Azul', en: 'The product id in Conta Azul' }),
    column('codigo', 'text', { 'pt-BR': 'O código', en: 'The code' }),
    column('nome', 'text', { 'pt-BR': 'O nome', en: 'The name' }),
    column('ean', 'text', { 'pt-BR': 'O código de barras EAN', en: 'The EAN barcode' }),
    column('tipo', 'text', { 'pt-BR': 'O tipo', en: 'The type' }),
    column('status', 'text', { 'pt-BR': 'A situação', en: 'The status' }),
    column('valor_venda', 'numeric', { 'pt-BR': 'O preço de venda', en: 'The sale price' }),
    column('custo_medio', 'numeric', { 'pt-BR': 'O custo médio', en: 'The average cost' }),
    column('saldo', 'numeric', { 'pt-BR': 'O saldo em estoque', en: 'The stock balance' }),
    column('estoque_minimo', 'numeric', { 'pt-BR': 'O estoque mínimo', en: 'The minimum stock' }),
    column('estoque_maximo', 'numeric', { 'pt-BR': 'O estoque máximo', en: 'The maximum stock' }),
    column('produtos_variacao', 'json', { 'pt-BR': 'As variações', en: 'The variations' }),
    column('ultima_atualizacao', 'timestamp', {
      'pt-BR': 'A última atualização',
      en: 'The last update',
    }),
  ],
})

const servicos = whole({
  name: 'servicos',
  operation: 'servicos',
  group: 'cadastros',
  label: { 'pt-BR': 'Serviços', en: 'Services' },
  description: {
    'pt-BR': 'Cada serviço, com código, descrição, preço, custo e situação.',
    en: 'Each service, with code, description, price, cost and status.',
  },
  columns: [
    ID({ 'pt-BR': 'O id do serviço no Conta Azul', en: 'The service id in Conta Azul' }),
    column('codigo', 'text', { 'pt-BR': 'O código', en: 'The code' }),
    column('descricao', 'text', { 'pt-BR': 'A descrição', en: 'The description' }),
    column('tipo_servico', 'text', {
      'pt-BR': 'Prestado, tomado ou ambos',
      en: 'Provided, taken or both',
    }),
    column('status', 'text', { 'pt-BR': 'A situação', en: 'The status' }),
    column('preco', 'numeric', { 'pt-BR': 'O preço', en: 'The price' }),
    column('custo', 'numeric', { 'pt-BR': 'O custo', en: 'The cost' }),
    column('codigo_cnae', 'text', { 'pt-BR': 'O CNAE', en: 'The CNAE code' }),
  ],
})

const vendas = whole({
  name: 'vendas',
  operation: 'vendas',
  group: 'vendas',
  label: { 'pt-BR': 'Vendas', en: 'Sales' },
  description: {
    'pt-BR':
      'Cada venda, com número, data, cliente, situação, total e origem. Os itens vêm numa etapa seguinte.',
    en: 'Each sale, with number, date, customer, status, total and origin. Its items come in a later step.',
  },
  columns: [
    ID({ 'pt-BR': 'O id da venda no Conta Azul', en: 'The sale id in Conta Azul' }),
    column('numero', 'bigint', { 'pt-BR': 'O número da venda', en: 'The sale number' }),
    column('data', 'date', { 'pt-BR': 'A data da venda', en: 'The sale date' }),
    column('tipo', 'text', { 'pt-BR': 'O tipo', en: 'The type' }),
    column('origem', 'text', { 'pt-BR': 'De onde veio a venda', en: 'Where the sale came from' }),
    column('total', 'numeric', { 'pt-BR': 'O total', en: 'The total' }),
    column(
      'cliente_id',
      'text',
      { 'pt-BR': 'O id do cliente', en: 'The customer id' },
      'cliente.id',
    ),
    column('cliente_nome', 'text', { 'pt-BR': 'O cliente', en: 'The customer' }, 'cliente.nome'),
    column(
      'situacao',
      'text',
      { 'pt-BR': 'A situação: aprovada, cancelada…', en: 'The status: approved, cancelled…' },
      'situacao.nome',
    ),
    column('id_contrato', 'text', {
      'pt-BR': 'O contrato que a gerou',
      en: 'The contract that made it',
    }),
    column('criado_em', 'timestamp', { 'pt-BR': 'A criação', en: 'The creation' }),
    column('data_alteracao', 'timestamp', { 'pt-BR': 'A última alteração', en: 'The last change' }),
  ],
})

const contasFinanceiras = whole({
  name: 'contas_financeiras',
  operation: 'contasFinanceiras',
  group: 'financeiro',
  label: { 'pt-BR': 'Contas financeiras', en: 'Financial accounts' },
  description: {
    'pt-BR': 'Cada conta financeira: banco, caixa, cartão ou aplicação, e se está ativa.',
    en: 'Each financial account: bank, cash, card or investment, and whether it is active.',
  },
  columns: [
    ID({ 'pt-BR': 'O id da conta no Conta Azul', en: 'The account id in Conta Azul' }),
    column('nome', 'text', { 'pt-BR': 'O nome', en: 'The name' }),
    column('tipo', 'text', { 'pt-BR': 'O tipo', en: 'The type' }),
    column('banco', 'text', { 'pt-BR': 'O banco', en: 'The bank' }),
    column('codigo_banco', 'bigint', { 'pt-BR': 'O código do banco', en: 'The bank code' }),
    column('agencia', 'text', { 'pt-BR': 'A agência', en: 'The branch' }),
    column('numero', 'text', { 'pt-BR': 'O número da conta', en: 'The account number' }),
    column('conta_padrao', 'boolean', {
      'pt-BR': 'Se é a conta padrão',
      en: 'Whether it is the default account',
    }),
    ACTIVE,
  ],
})

const categorias = whole({
  name: 'categorias',
  operation: 'categorias',
  group: 'financeiro',
  label: { 'pt-BR': 'Categorias financeiras', en: 'Financial categories' },
  description: {
    'pt-BR': 'Cada categoria financeira, com o tipo, a categoria pai e a entrada no DRE.',
    en: 'Each financial category, with its type, parent category and income statement line.',
  },
  columns: [
    ID({ 'pt-BR': 'O id da categoria no Conta Azul', en: 'The category id in Conta Azul' }),
    column('nome', 'text', { 'pt-BR': 'O nome', en: 'The name' }),
    column('tipo', 'text', {
      'pt-BR': 'O tipo: receita ou despesa',
      en: 'The type: revenue or expense',
    }),
    column('categoria_pai', 'text', {
      'pt-BR': 'O id da categoria pai; vazio na raiz',
      en: 'The parent category id; empty at the root',
    }),
    column('entrada_dre', 'text', {
      'pt-BR': 'A linha do DRE em que entra',
      en: 'The income statement line it enters',
    }),
    column('considera_custo_dre', 'boolean', {
      'pt-BR': 'Se conta como custo no DRE',
      en: 'Whether it counts as a cost in the income statement',
    }),
  ],
})

const centrosDeCusto = whole({
  name: 'centros_de_custo',
  operation: 'centrosDeCusto',
  group: 'financeiro',
  label: { 'pt-BR': 'Centros de custo', en: 'Cost centers' },
  description: {
    'pt-BR': 'Cada centro de custo, com código e se está ativo.',
    en: 'Each cost center, with code and whether it is active.',
  },
  columns: [
    ID({
      'pt-BR': 'O id do centro de custo no Conta Azul',
      en: 'The cost center id in Conta Azul',
    }),
    column('codigo', 'text', { 'pt-BR': 'O código', en: 'The code' }),
    column('nome', 'text', { 'pt-BR': 'O nome', en: 'The name' }),
    ACTIVE,
  ],
})

const dre = whole({
  name: 'dre',
  operation: 'categoriasDre',
  group: 'financeiro',
  label: { 'pt-BR': 'Estrutura do DRE', en: 'Income statement structure' },
  description: {
    'pt-BR':
      'Cada linha de primeiro nível do DRE, com as sublinhas e as categorias financeiras ligadas.',
    en: 'Each first-level income statement line, with its sublines and linked financial categories.',
  },
  columns: [
    ID({ 'pt-BR': 'O id da linha', en: 'The line id' }),
    column('codigo', 'text', { 'pt-BR': 'O código', en: 'The code' }),
    column('descricao', 'text', { 'pt-BR': 'A descrição', en: 'The description' }),
    column('posicao', 'bigint', { 'pt-BR': 'A ordem no DRE', en: 'The order in the statement' }),
    column('indica_totalizador', 'boolean', {
      'pt-BR': 'Se é uma linha de total',
      en: 'Whether it is a total line',
    }),
    column('subitens', 'json', { 'pt-BR': 'As sublinhas', en: 'The sublines' }),
    column('categorias_financeiras', 'json', {
      'pt-BR': 'As categorias financeiras ligadas',
      en: 'The linked financial categories',
    }),
  ],
})

export const tables = defineTables({
  declared: [
    pessoas,
    produtos,
    servicos,
    vendas,
    contasFinanceiras,
    categorias,
    centrosDeCusto,
    dre,
  ],
})
