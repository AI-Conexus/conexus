export { answerInOrder, runConformance } from './conformance.ts'
export {
  assertFixedExist,
  assertRefusalsRead,
  assertWriteNeedsProofToRefuse,
  SENT_AT,
} from './conformance-declared.ts'
export {
  answerOf,
  type CredentialFake,
  type Fake,
  type OAuthFake,
  signIn,
} from './conformance-session.ts'
export {
  assertAccountTables,
  assertDeletesColumns,
  assertListsWalk,
  assertTreatedColumns,
  sendTo,
  tableReachOf,
  walkTable,
} from './conformance-tables.ts'
export { LOGO_MAX_BYTES, logoProblems } from './logo.ts'
export { serveOnLoopback } from './loopback.ts'
export {
  authorizePage,
  consentPage,
  exchangeCode,
  type Held,
  nextKey,
  recordedToken,
  tokenRoute,
} from './oauth-double.ts'
export { fetchText } from './page.ts'
export { caderno } from './test-connector-account.ts'
export {
  type CadernoFake,
  type CadernoNotebook,
  CONTA_DOIS,
  CONTA_UM,
  cadernoFake,
} from './test-connector-account-fake.ts'
export { cofre } from './test-connector-key.ts'
export { type CofreFake, cofreFake, KEY_LIFE_SECONDS } from './test-connector-key-fake.ts'
