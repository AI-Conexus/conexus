import { readsOf } from '@conexus/connector-sdk'
import { anuncios, anunciosDetalhe, descricao, estoque, qualidade } from './anuncios.ts'
import { conta } from './conta.ts'
import { envio, estoqueFull, prazoDoEnvio } from './envios.ts'
import { cobrancasDoPeriodo, notaFiscalDoPedido, periodosDeFaturamento } from './faturamento.ts'
import { mensagensDoPacote, mensagensNaoLidas } from './mensagens.ts'
import { maisVendidos, tarifaDeVenda, tendencias } from './mercado.ts'
import { visitas } from './metricas.ts'
import { perguntas, tempoDeResposta } from './perguntas.ts'
import { promocoes } from './promocoes.ts'
import { devolucao, reclamacao, reclamacoes } from './reclamacoes.ts'
import { pacote, pedido, pedidos } from './vendas.ts'

/** The order the probes run in: each read comes after the ones its probe reads (`from`), and `conta` first. */
const ready = readsOf({
  conta,
  anuncios,
  anunciosDetalhe,
  descricao,
  estoque,
  qualidade,
  pedidos,
  pedido,
  pacote,
  envio,
  prazoDoEnvio,
  estoqueFull,
  perguntas,
  tempoDeResposta,
  mensagensNaoLidas,
  mensagensDoPacote,
  reclamacoes,
  reclamacao,
  devolucao,
  promocoes,
  visitas,
  periodosDeFaturamento,
  cobrancasDoPeriodo,
  notaFiscalDoPedido,
  tendencias,
  maisVendidos,
  tarifaDeVenda,
})

/** The ready reads, in that order: what the connector declares as its `operations`. */
export const mercadoLivreOperations = Object.values(ready)

/** Every read of the connector by its id: what an app's typed client is made of (`calls.ts`). */
export const mercadoLivreReads = ready

/** The subjects and their labels; each has a part of the skill. */
export const mercadoLivreSubjects = {
  conta: { 'pt-BR': 'Conta', en: 'Account' },
  anuncios: { 'pt-BR': 'Anúncios', en: 'Listings' },
  vendas: { 'pt-BR': 'Vendas', en: 'Sales' },
  envios: { 'pt-BR': 'Envios', en: 'Shipments' },
  perguntas: { 'pt-BR': 'Perguntas', en: 'Questions' },
  mensagens: { 'pt-BR': 'Mensagens', en: 'Messages' },
  reclamacoes: { 'pt-BR': 'Reclamações', en: 'Claims' },
  promocoes: { 'pt-BR': 'Promoções', en: 'Promotions' },
  metricas: { 'pt-BR': 'Métricas', en: 'Metrics' },
  faturamento: { 'pt-BR': 'Faturamento', en: 'Billing' },
  mercado: { 'pt-BR': 'Mercado', en: 'Market' },
} as const
