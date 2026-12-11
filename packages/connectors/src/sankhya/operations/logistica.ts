import { get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { companyProbe, empresas } from './cadastros.ts'
import { Code, DayAndTime, defineRoute, Page } from './route.ts'

export const transportadoras = defineRoute({
  id: 'transportadoras',
  subject: 'logistica',
  summary: {
    'pt-BR':
      'Lista as transportadoras (código, nome, CNPJ, cidade); a página começa em 0. `modifiedSince` traz só o que mudou depois de uma data.',
    en: 'Lists the carriers (code, name, CNPJ, city); the page starts at 0. `modifiedSince` brings only what changed after a date.',
  },
  label: { 'pt-BR': 'Transportadoras', en: 'Carriers' },
  input: z.strictObject({ page: Page(0), modifiedSince: DayAndTime.optional() }),
  rowsAt: 'transportadoras',
  probe: () => ({ page: 0 }),
  request: (input) => get('/v1/parceiros/transportadoras', input),
})

export const ordensCarga = defineRoute({
  id: 'ordensCarga',
  subject: 'logistica',
  summary: {
    'pt-BR':
      'Lista as ordens de carga de uma empresa (veículo, motorista, transportadora, situação); a página começa em 0.',
    en: 'Lists the load orders of a company (vehicle, driver, carrier, status); the page starts at 0.',
  },
  label: { 'pt-BR': 'Ordens de carga', en: 'Load orders' },
  input: z.strictObject({ codigoEmpresa: Code, page: Page(0) }),
  rowsAt: 'ordensCarga',
  from: [empresas.id],
  probe: companyProbe(0),
  request: (input) => get('/v1/logistica/ordens-carga', input),
})
