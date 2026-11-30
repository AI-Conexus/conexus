import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { RequestContext } from '@mastra/core/request-context'
import { Template } from 'e2b'
import { builderTemplate } from '../e2b/builder-template.ts'
import { AppSandboxes } from './sandboxes.ts'
import type { LocalMachines } from './testing/local-machines.ts'
import { createLocalMachines } from './testing/local-machines.ts'
import { HARNESS_APP_ID_KEY } from './types.ts'
import { createBuilderWorkspace, SKILLS_DIR } from './workspace.ts'

let machines: LocalMachines

before(async () => {
  machines = await createLocalMachines()
})

after(async () => {
  await machines.dispose()
})

function contextFor(appId: string): RequestContext {
  const requestContext = new RequestContext()
  requestContext.set(HARNESS_APP_ID_KEY, appId)
  return requestContext
}

describe('createBuilderWorkspace', () => {
  test('resolves the same sandbox for the same app and another for a different app', async () => {
    const workspace = createBuilderWorkspace(new AppSandboxes(machines.factory))

    const first = await workspace.resolveSandbox({ requestContext: contextFor('a') })
    const again = await workspace.resolveSandbox({ requestContext: contextFor('a') })
    const other = await workspace.resolveSandbox({ requestContext: contextFor('b') })

    assert.notEqual(first, undefined)
    assert.equal(again, first)
    assert.notEqual(other, first)
  })

  test('resolves the filesystem of the app machine', async () => {
    const sandboxes = new AppSandboxes(machines.factory)
    const workspace = createBuilderWorkspace(sandboxes)

    const filesystem = await workspace.resolveFilesystem({ requestContext: contextFor('fs-app') })

    assert.equal(filesystem, sandboxes.forApp('fs-app').filesystem)
  })

  test('fails a request without an app instead of sharing a machine', async () => {
    const workspace = createBuilderWorkspace(new AppSandboxes(machines.factory))

    await assert.rejects(
      workspace.resolveSandbox({ requestContext: new RequestContext() }),
      /app id/,
    )
  })

  test('discovers the skills on the disk of the resolved app machine', async () => {
    const workspace = createBuilderWorkspace(new AppSandboxes(machines.factory))
    const skillDir = join(machines.root, 'skill-app', SKILLS_DIR, 'demo-skill')
    await mkdir(skillDir, { recursive: true })
    await writeFile(
      join(skillDir, 'SKILL.md'),
      '---\nname: demo-skill\ndescription: A skill used only by the test.\n---\n\nDo the demo.\n',
    )

    const scoped = await workspace.skills?.getScoped?.({ requestContext: contextFor('skill-app') })
    const names = (await scoped?.list())?.map((skill) => skill.name)

    assert.deepEqual(names, ['demo-skill'])
  })

  test('does not show the skills of one app to another', async () => {
    const workspace = createBuilderWorkspace(new AppSandboxes(machines.factory))
    const skillDir = join(machines.root, 'owner', SKILLS_DIR, 'private-skill')
    await mkdir(skillDir, { recursive: true })
    await writeFile(
      join(skillDir, 'SKILL.md'),
      '---\nname: private-skill\ndescription: Only the owner machine has it.\n---\n\nSecret.\n',
    )

    const scoped = await workspace.skills?.getScoped?.({ requestContext: contextFor('stranger') })

    assert.deepEqual(await scoped?.list(), [])
  })
})

describe('E2B builder template', () => {
  test('copies the testar-app skill to the directory the workspace reads skills from', async () => {
    const { steps } = JSON.parse(await Template.toJSON(builderTemplate))
    const copySkills = steps.find(
      (step: { type: string; args: string[] }) => step.type === 'COPY' && step.args[0] === 'skills',
    )
    assert.equal(copySkills?.args[1], SKILLS_DIR)
  })
})
