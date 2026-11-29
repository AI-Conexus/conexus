import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { Template, defaultBuildLogger } from 'e2b'
import { templateLine, templateName } from '../../../../../../../infra/e2b/name.ts'
import { builderTemplate } from './builder-template.ts'

// Publish runs this from the Release's commit, with the account's key in E2B_API_KEY (the SDK reads it).
// The tag is the commit, so a build never replaces the template production runs and the old tag is the
// rollback; the last line is the one the deploy gives the Hub as HUB_E2B_TEMPLATE.
const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
  cwd: resolve(import.meta.dirname),
  encoding: 'utf8',
}).trim()
const name = templateName(commit)

await Template.build(builderTemplate, name, {
  cpuCount: 2,
  memoryMB: 4096,
  onBuildLogs: defaultBuildLogger(),
})

console.log(templateLine(name))
