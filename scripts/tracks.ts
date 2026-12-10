import { basename } from 'node:path'
import type { Track } from './cli.ts'

export function trackOfFile(file: string): Track | undefined {
  if (basename(file) === 'AGENTS.md') return undefined
  if (file === 'DESIGN.md' || /^apps\/web\/src\/(brand|components)\//.test(file)) return 'redesenho'
  if (file.startsWith('packages/agents/src/assistant/')) return 'agentes-e-apps'
  if (/^packages\/connectors\/src\/[^/]+\//.test(file)) return 'dados'
  return /^(apps|packages|tests|infra)\//.test(file) ? 'frontier' : undefined
}
