import assert from 'node:assert/strict'
import { test } from 'node:test'
import { queued, withOwnerLock } from '../../testing/test-database.ts'
import { call } from '../../testing/test-hub.ts'
import { companyForVersions, send } from './test-versions.ts'

test('tirada no meio', async (t) => {
  const subject = await companyForVersions(t)
  const { hub, ana, bruno, projects, projectId } = subject
  const outcome = await withOwnerLock(
    hub.test,
    'select 1 from projects.project_member where project_id = $1 and person_id = $2 for update',
    [projectId, bruno.id],
    async (release) => {
      // Bruno's send holds his row in the Projeto from its first transaction (S8): it waits here.
      const sending = send(subject, bruno).then(
        (turned) => ({ kind: 'SENT', turned }) as const,
        (error: unknown) => ({ kind: 'REFUSED', error }) as const,
      )
      await queued(hub.test, 1)
      const takenOut = call(hub, ana, 'DELETE', `${projects}/${projectId}/people/${bruno.id}`)
      await queued(hub.test, 2)
      await release()
      return { sent: await sending, taken: await takenOut }
    },
  )
  assert.equal(outcome.taken.statusCode, 204, outcome.taken.body)
  // The removal committed after the send's first transaction and before its last: the last refuses,
  // and no version reaches the Prévia.
  assert.equal(outcome.sent.kind === 'SENT' ? outcome.sent.turned.preview : undefined, undefined)
  assert.deepEqual(
    await hub.test.asOwner(
      `select app.live_version_id, app_version.state from apps.app
        join apps.app_version on app_version.project_id = app.project_id
        where app.project_id = $1`,
      [projectId],
    ),
    [{ live_version_id: null, state: 'failed' }],
  )
})
