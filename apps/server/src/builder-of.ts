import { CompanyId } from '@conexus/contracts'
import type { CloudflareApps } from './infra/cloudflare/cloudflare.ts'
import { testAppSender } from './infra/cloudflare/publish-test-app.ts'
import type { Config } from './infra/config/config.ts'
import type { Database } from './infra/database/database.ts'
import type { FailureLog } from './infra/failure.ts'
import type { BuilderDeps } from './modules/agents/mastra/index.ts'
import { e2bMachines, hubModels } from './modules/agents/mastra/index.ts'
import { hostLabelOfProject } from './platform/projects/index.ts'

/** Only the Studio opens the Builder today, and it works on its configured company's Projetos. */
function studioLabelOf(config: Config, database: Database): BuilderDeps['testAppLabelOf'] {
  return async (appId) =>
    config.studio === undefined
      ? undefined
      : hostLabelOfProject(database, { companyId: CompanyId.parse(config.studio.company), appId })
}

/** What the Builder runs on: its machines, its models and the test app's door; a test's replace them. */
export function builderOf(
  deps: Readonly<{
    database: Database
    config: Config
    log: FailureLog
    cloudflare: CloudflareApps
    identity: Parameters<typeof hubModels>[0]['identity']
    builder?: Partial<BuilderDeps>
  }>,
): BuilderDeps {
  const { database, config, log, identity } = deps
  return {
    machine: e2bMachines({
      apiKey: config.e2bApiKey.reveal(),
      template: config.machineTemplate,
      sandboxPrefix: `conexus-${config.installationId}`,
    }),
    models: hubModels({ database, identity, sealKeys: config.sealKeys, log }),
    sendTestApp: testAppSender(deps.cloudflare, config.appsDomain),
    testAppLabelOf: studioLabelOf(config, database),
    ...deps.builder,
  }
}
