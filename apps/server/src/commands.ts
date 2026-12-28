import { appendFileSync } from 'node:fs'
import { FAILURES } from '@conexus/contracts'
import { firstPersonArguments } from './first-person-arguments.ts'
import { readConfig } from './infra/config/config.ts'
import { assertMigrated, assertRuntimeLogin, openDatabase } from './infra/database/database.ts'
import { migrate } from './infra/database/migrate.ts'
import { Failure } from './infra/failure.ts'
import { bootLog } from './infra/lifecycle.ts'
import { createMail } from './infra/mail/mail.ts'
import { labCalibration } from './modules/agents/mastra/index.ts'
import { createIdentity, passwordLinkText } from './platform/identity/index.ts'

export async function runMigrate(): Promise<void> {
  const config = readConfig('migrate')
  await migrate({
    ownerUrl: config.migrationDatabaseUrl,
    runtimeUrl: config.databaseUrl,
    mastraUrl: config.mastraDatabaseUrl,
  })
  const log = bootLog(config.logLevel)
  log.info('MASTRA_LOGIN_READY')
  log.info('MIGRATED')
}

export async function runFirstPerson(args: string[]): Promise<void> {
  const input = firstPersonArguments(args)
  const config = readConfig('serve')
  const log = bootLog(config.logLevel)
  const database = openDatabase({ url: config.databaseUrl, log })
  try {
    await assertRuntimeLogin(database)
    await assertMigrated(database)
    const sendMail = createMail({ config, log })
    const identity = createIdentity({ database, config, log, sendMail })
    const { link } = await identity.firstPerson({ name: input.name, email: input.email })
    appendFileSync(input.summary, passwordLinkText(input.name, link))
    log.info({}, 'FIRST_PERSON_LINK_GIVEN')
  } catch (error) {
    if (error instanceof Failure && error.code === 'FIRST_PERSON_EXISTS') {
      appendFileSync(input.summary, `${FAILURES.FIRST_PERSON_EXISTS.phrase}\n`)
    }
    throw error
  } finally {
    await database.close()
  }
}

/** What `judge:calibrate --arms apps/server/src/commands.ts` loads inside the running Hub. */
export async function calibrationArms(env?: NodeJS.ProcessEnv) {
  const config = readConfig('serve', env)
  if (!config.lab) throw new Failure('LAB_NOT_CONFIGURED')
  const log = bootLog(config.logLevel)
  const database = openDatabase({ url: config.databaseUrl, log })
  await assertRuntimeLogin(database)
  await assertMigrated(database)
  const sendMail = createMail({ config, log })
  const identity = createIdentity({ database, config, log, sendMail })
  const deps = { database, identity: identity.ports, log, sealKeys: config.sealKeys }
  return { ...(await labCalibration(deps, config.lab)), close: () => database.close() }
}
