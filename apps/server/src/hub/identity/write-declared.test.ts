// Defect: a write ships that says nothing about another person's change.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Operation } from '@conexus/hub-api'
import * as api from '@conexus/hub-api'
import { isDeclaredOperation } from '@conexus/hub-api'
import { z } from 'zod'

/** The writes still to declare. `scripts/not-declared.ts` writes it and only shrinks it. */
const NOT_DECLARED = z
  .array(z.string())
  .parse(JSON.parse(readFileSync(join(import.meta.dirname, 'write-not-declared.json'), 'utf8')))

/** The writes that declared nothing when the rule began: the list takes no other name. */
const BORN = new Set([
  'acceptInvitation',
  'addNetworkDomain',
  'answerConnectionLink',
  'approveTreatmentVersion',
  'assignModelAccount',
  'callAppConnector',
  'cancelAppInvitation',
  'cancelInvitation',
  'changeAppAccess',
  'changeMemberRole',
  'changeModelAccount',
  'clearMyModelDefault',
  'closeAllNetwork',
  'completeConnectionSignIn',
  'completeModelAccountSignIn',
  'connectModelAccount',
  'correctClient',
  'createAppFrameHandoff',
  'createAppSession',
  'createClientLake',
  'createConnectionLink',
  'createInvitation',
  'createInvitationPassword',
  'createLakeFolder',
  'createProject',
  'declineInvitation',
  'deleteClient',
  'deleteClientLake',
  'deleteConnectionNote',
  'deleteProject',
  'deleteSavedQuery',
  'discoverConnectionTables',
  'grantProjectConnection',
  'inviteToApp',
  'linkConnection',
  'markNotificationsRead',
  'moveLakeTable',
  'openAllNetwork',
  'orderModelAccounts',
  'pollModelAccountSignIn',
  'proposeTreatment',
  'proposeTreatmentVersion',
  'publishAppVersion',
  'readCompanyData',
  'reconnectConnection',
  'recordAppRead',
  'registerClient',
  'removeMember',
  'removeModelAccount',
  'removeNetworkDomain',
  'renewInvitation',
  'revokeAllAppAccess',
  'refreshLakeTables',
  'revokeAppAccess',
  'revokeProjectConnection',
  'runLakeCopy',
  'runTreatmentNow',
  'saveQuery',
  'setAccountKinds',
  'setCompanyNickname',
  'setDefaultModel',
  'setMemberProfile',
  'setModelFallback',
  'setMyModelDefault',
  'setObservationalMemoryModel',
  'shareProject',
  'startConnectionSignIn',
  'startModelAccountSignIn',
  'stopLakeCopyRun',
  'stopTreatmentRun',
  'testConnection',
  'unlinkConnection',
  'unshareProject',
])

const bare = Object.values(api)
  .flatMap((value): Operation[] => (isDeclaredOperation(value) ? [value] : []))
  .filter((operation) => operation.method !== 'GET' && operation.write === undefined)
  .map(({ id }) => id)

test('toda gravação declara no contrato o que faz com a mudança de outra pessoa, ou está na lista das que faltam', () => {
  assert.deepEqual(
    bare.filter((id) => !NOT_DECLARED.includes(id)),
    [],
    'declare `write` no contrato; uma edição leva o corpo de `edit()`',
  )
})

test('a lista das que faltam só diminui: nela não fica operação declarada, que saiu ou que nasceu depois', () => {
  assert.deepEqual(
    NOT_DECLARED.filter((id) => !bare.includes(id)),
    [],
    'rode node scripts/not-declared.ts',
  )
  assert.deepEqual(
    NOT_DECLARED.filter((id) => !BORN.has(id)),
    [],
    'uma gravação nova declara `write`; a lista não a recebe',
  )
})
