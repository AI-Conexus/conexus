import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { WorkspaceFilesystem, WorkspaceSandbox } from '@mastra/core/workspace'
import { LocalFilesystem, LocalSandbox } from '@mastra/core/workspace'
import type { AppMachine } from '../types.ts'

export type LocalMachines = {
  root: string
  created: string[]
  // biome-ignore lint/plugin: it stands for AppMachineFactory (C23)
  factory: (ctx: { appId: string }) => AppMachine
  dispose: () => Promise<void>
}

export function stoppable(
  sandbox: WorkspaceSandbox,
): WorkspaceSandbox & { stop: () => Promise<void> } {
  assert.ok(sandbox.stop, 'the local sandbox implements stop')
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: the assert above proves `stop` exists; the interface types it optional
  return sandbox as WorkspaceSandbox & { stop: () => Promise<void> }
}

function rootedAt(basePath: string): WorkspaceFilesystem {
  const filesystem = new LocalFilesystem({ id: `fs-${basePath}`, basePath })
  return new Proxy(filesystem, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property, target)
      if (typeof value !== 'function') return value
      return (first: unknown, ...rest: unknown[]) =>
        value.call(
          target,
          typeof first === 'string' && first.startsWith('/') ? first.slice(1) : first,
          ...rest,
        )
    },
  })
}

export async function createLocalMachines(): Promise<LocalMachines> {
  const root = await mkdtemp(join(tmpdir(), 'harness-machines-'))
  const created: string[] = []
  return {
    root,
    created,
    factory: ({ appId }) => {
      created.push(appId)
      const basePath = join(root, appId)
      return {
        sandbox: new LocalSandbox({ id: `sandbox-${appId}`, workingDirectory: basePath }),
        filesystem: rootedAt(basePath),
      }
    },
    dispose: () => rm(root, { recursive: true, force: true }),
  }
}
