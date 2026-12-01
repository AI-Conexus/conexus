import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { test } from 'node:test'
import { starterDir } from '@conexus/app-authoring'
import { Template } from 'e2b'
import { z } from 'zod'
import { builderTemplate, builderTemplateOf } from './builder-template.ts'

const Steps = z.object({
  steps: z.array(
    z.object({ type: z.string(), args: z.array(z.string()), filesHash: z.string().optional() }),
  ),
})
async function stepsOf(template: Parameters<typeof Template.toJSON>[0]) {
  return Steps.parse(JSON.parse(await Template.toJSON(template))).steps
}

test('o template cria a pasta do app como user, copia o modelo inicial para ela, instala lá e não copia skills', async () => {
  const steps = await stepsOf(builderTemplate)

  const copies = steps.filter((step) => step.type === 'COPY')
  assert.deepEqual(
    copies.map((step) => step.args),
    [['.', '/home/user/app', 'user', '']],
  )
  const copy = steps.findIndex((step) => step.type === 'COPY')
  assert.deepEqual(
    steps.slice(copy - 1, copy + 2).map((step) => [step.type, step.args[0]]),
    [
      ['WORKDIR', '/home/user/app'],
      ['COPY', '.'],
      ['RUN', 'npm ci'],
    ],
  )
})

test('o que alguém rodou no modelo inicial, node_modules e dist, não entra no que o template copia', async (t) => {
  const used = await mkdtemp(join(tmpdir(), 'conexus-starter-'))
  t.after(() => rm(used, { recursive: true, force: true }))
  await cp(starterDir, used, {
    recursive: true,
    filter: (path) => !['node_modules', 'dist'].includes(basename(path)),
  })
  // One copy, before and after: the hash covers folder modes, which a copy does not keep.
  async function hashOfTheCopy() {
    return (await stepsOf(builderTemplateOf(used))).find((step) => step.type === 'COPY')?.filesHash
  }
  const clean = await hashOfTheCopy()
  for (const file of ['node_modules/left-behind/index.js', 'dist/index.html']) {
    await mkdir(join(used, dirname(file)), { recursive: true })
    await writeFile(join(used, file), 'left behind')
  }

  assert.ok(clean)
  assert.equal(await hashOfTheCopy(), clean)
})
