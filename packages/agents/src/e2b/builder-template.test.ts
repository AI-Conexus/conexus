import assert from 'node:assert/strict'
import { test } from 'node:test'
import { starterDir } from '@conexus/app-authoring'
import { Template } from 'e2b'
import { z } from 'zod'
import { builderTemplate } from './builder-template.ts'

const Steps = z.object({
  steps: z.array(
    z.object({ type: z.string(), args: z.array(z.string()), filesHash: z.string().optional() }),
  ),
})
async function stepsOf(template: Parameters<typeof Template.toJSON>[0]) {
  return Steps.parse(JSON.parse(await Template.toJSON(template))).steps
}

test('o template copia o modelo inicial para a pasta do app, instala lá e não copia skills', async () => {
  const steps = await stepsOf(builderTemplate)

  const copies = steps.filter((step) => step.type === 'COPY')
  assert.deepEqual(
    copies.map((step) => step.args),
    [['.', '/home/user/app', 'user', '']],
  )
  const after = steps.slice(steps.findIndex((step) => step.type === 'COPY') + 1)
  assert.deepEqual(
    after.slice(0, 2).map((step) => [step.type, step.args[0]]),
    [
      ['WORKDIR', '/home/user/app'],
      ['RUN', 'npm ci'],
    ],
  )
  // `.` is the starter: the same bytes a template whose context is the starter's folder would copy.
  const [expected] = await stepsOf(
    Template({ fileContextPath: starterDir, fileIgnorePatterns: ['node_modules', 'dist'] })
      .fromNodeImage('24')
      .copy('.', '/home/user/app', { user: 'user' }),
  ).then((all) => all.filter((step) => step.type === 'COPY'))
  assert.equal(copies[0]?.filesHash, expected?.filesHash)
})
