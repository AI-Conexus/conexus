export type { CredentialFake, Fake, OAuthFake } from '@conexus/connector-sdk/testing'
// The invented connector whose account has tables of its own, for the adapter's tests.
export { CONTA_DOIS, CONTA_UM, caderno, cadernoFake } from '@conexus/connector-sdk/testing'
export { gmailFake } from './gmail/fake.ts'
export { googleAgendaFake } from './google-agenda/fake.ts'
export { googleAnalyticsFake } from './google-analytics/fake.ts'
export { googleDriveFake } from './google-drive/fake.ts'
export { hubspotFake } from './hubspot/fake.ts'
export { mercadoLivreFake } from './mercado-livre/fake.ts'
export { MERCADO_LIVRE_FACTS } from './mercado-livre/fake-facts.ts'
export { sankhyaFake } from './sankhya/fake.ts'
export type { SalesSet } from './sankhya/fake-sales.ts'
export {
  changedOn,
  PADARIA_SOL_FILIAL,
  PADARIA_SOL_MATRIZ,
  salesDatabase,
  soldBy,
} from './sankhya/fake-sales.ts'
export { searchConsoleFake } from './search-console/fake.ts'
export {
  DISCOVERED_TYPES,
  type ExpectedTable,
  HUBSPOT_DISCOVERY,
  SANKHYA_DISCOVERY,
} from './tables-fixture.ts'
export { youtubeFake } from './youtube/fake.ts'
