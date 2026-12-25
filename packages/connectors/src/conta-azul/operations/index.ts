import { readsOf } from '@conexus/connector-sdk'
import { pessoas, produtos, servicos } from './cadastros.ts'
import {
  categorias,
  categoriasDre,
  centrosDeCusto,
  contasAPagar,
  contasAReceber,
  contasFinanceiras,
  parcela,
} from './financeiro.ts'
import { itensDeVenda, vendas } from './vendas.ts'

// In probe order: each read after the ones its `from` names.
const ready = readsOf({
  contasAReceber,
  contasAPagar,
  parcela,
  contasFinanceiras,
  categorias,
  centrosDeCusto,
  categoriasDre,
  vendas,
  itensDeVenda,
  pessoas,
  produtos,
  servicos,
})

/** The ready reads, in order: what the connector declares as its `operations`. */
export const contaAzulOperations = Object.values(ready)

/** The subjects and their labels; each has a part of the skill. */
export const contaAzulSubjects = {
  financeiro: { 'pt-BR': 'Financeiro', en: 'Finance' },
  vendas: { 'pt-BR': 'Vendas', en: 'Sales' },
  cadastros: { 'pt-BR': 'Cadastros', en: 'Records' },
} as const
