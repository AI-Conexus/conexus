import type { MachineTemplate } from '@conexus/agents/e2b'
import { Email, Version } from '@conexus/hub-api'
import { z } from 'zod'
import { AppLoginKey, CloudflareAppsToken, CloudflareName } from './config-apps.ts'
import type { AwsConfig } from './config-aws.ts'
import { AwsEnvironment, awsConfigOf } from './config-aws.ts'
import type { BridgesConfig } from './config-bridges.ts'
import { BridgesEnvironment, bridgesConfigOf } from './config-bridges.ts'
import type { ConnectorApp } from './config-connectors.ts'
import { ConnectorApps } from './config-connectors.ts'
import type { GitCopyBucket } from './config-git.ts'
import { GitCopyKey, GitEnvironment } from './config-git.ts'
import type { InstallationId } from './config-machine.ts'
import { E2bApiKey, MachineEnvironment } from './config-machine.ts'
import { PublicOrigin } from './config-origin.ts'
import type { StudioConfig } from './config-studio.ts'
import { StudioEnvironment, studioConfigOf } from './config-studio.ts'
import type { ToolsAccess, ToolsOrigin } from './config-tools.ts'
import { ToolsEnvironment, toolsConfigOf } from './config-tools.ts'
import { DatabaseUrl } from './database.ts'
import { Failure } from './failure.ts'
import type { SealKeys } from './seal.ts'
import { parseSealKeys } from './seal.ts'
import { Secret } from './secret.ts'
import { readSecretFile } from './secret-file.ts'

const LOG_LEVELS = ['error', 'warn', 'info', 'debug'] as const
type LogLevel = (typeof LOG_LEVELS)[number]

const SESSION_SECRET_MIN_LENGTH = 32

/** Signs the session cookie: a copy of the database without it opens no session (security S16). */
export type SessionSecret = Secret<'SessionSecret'>
export const SessionSecret = {
  parse(value: string): SessionSecret {
    if (value.length < SESSION_SECRET_MIN_LENGTH) throw new TypeError('session secret too short')
    return new Secret('SessionSecret', value)
  },
}

/** The domain the apps' hosts live one label under, such as `<name>--<nickname>.<domain>` (0024). */
export const AppsDomain = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*(\.[a-z0-9]+(-[a-z0-9]+)*)+$/)
  .brand('AppsDomain')
export type AppsDomain = z.infer<typeof AppsDomain>

const LOOPBACK = ['127.0.0.1', 'localhost', '[::1]']

/** A credential leaves only over https; plain http is allowed only to this machine, where no wire sees it. */
function overHttpsOrLoopback(value: string): boolean {
  const url = URL.parse(value)
  if (url?.protocol === 'https:') return true
  return url?.protocol === 'http:' && LOOPBACK.includes(url.hostname)
}

/** The mail provider's send address, with the account in it: the one place mail goes (S36). */
export const MailApiUrl = z.string().refine(overHttpsOrLoopback).brand('MailApiUrl')
export type MailApiUrl = z.infer<typeof MailApiUrl>

/** Sends mail as the installation; `createMail` in mail.ts reveals it into its request (S35). */
export type MailToken = Secret<'MailToken'>
export const MailToken = {
  parse(value: string): MailToken {
    return new Secret('MailToken', value)
  },
}

/** The Neon API the companies' key is sent to: the one place it goes (S36). */
export const NeonApiUrl = z.string().refine(overHttpsOrLoopback).brand('NeonApiUrl')
export type NeonApiUrl = z.infer<typeof NeonApiUrl>

/** Where the Git copy's bucket answers when it is not Cloudflare R2's own address: a test double on this machine. */
const GitCopyUrl = z.string().refine(overHttpsOrLoopback).brand('GitCopyUrl')
type GitCopyUrl = z.infer<typeof GitCopyUrl>

/**
 * A connector's local double, by the connector's id (`sankhya=http://127.0.0.1:4180`): only this
 * machine, with a port. A provider's real origin lives only in the connector's definition (S36).
 */
const ConnectorOrigin = z.string().refine((value) => {
  const url = URL.parse(value)
  return (
    url?.protocol === 'http:' &&
    LOOPBACK.includes(url.hostname) &&
    url.port !== '' &&
    url.origin === value
  )
})
const ConnectorOrigins = z
  .string()
  .transform((value) => value.split(',').map((pair) => pair.trim().split('=')))
  .pipe(z.array(z.tuple([z.string().regex(/^[a-z][a-z0-9-]{1,31}$/), ConnectorOrigin])))
  .transform((pairs): ReadonlyMap<string, string> => new Map(pairs))

/** The Neon organization that holds the companies' projects, apart from the Hub's own (decision 0040). */
export const NeonOrgId = z.string().min(1).brand('NeonOrgId')
export type NeonOrgId = z.infer<typeof NeonOrgId>

/** Creates and deletes the companies' Neon projects; `createNeonProjects` reveals it into its client (S36). */
export type NeonApiKey = Secret<'NeonApiKey'>
export const NeonApiKey = {
  parse(value: string): NeonApiKey {
    return new Secret('NeonApiKey', value)
  },
}

/** Cloudflare's API the apps' token is sent to: the one place it goes (S36). */
export const CloudflareApiUrl = z.string().refine(overHttpsOrLoopback).brand('CloudflareApiUrl')
export type CloudflareApiUrl = z.infer<typeof CloudflareApiUrl>

type BaseConfig = {
  version: Version
  port: number
  logLevel: LogLevel
  databaseUrl: DatabaseUrl
  mastraDatabaseUrl: DatabaseUrl
}

export { PublicOrigin }
export type Config = BaseConfig & {
  edgePort: number
  appsDomain: AppsDomain
  publicOrigin: PublicOrigin
  sessionSecret: SessionSecret
  mailApiUrl: MailApiUrl
  mailFrom: Email
  mailToken: MailToken
  neonApiUrl: NeonApiUrl
  neonOrgId: NeonOrgId
  neonApiKey: NeonApiKey
  appLoginKey: AppLoginKey
  cloudflareApiUrl: CloudflareApiUrl
  cloudflareAccountId: CloudflareName
  appsNamespace: CloudflareName
  cloudflareAppsToken: CloudflareAppsToken
  /** The bridges to a company's private database; absent, a bridge link answers 503. */
  bridges?: BridgesConfig
  toolsOrigin: ToolsOrigin
  toolsAccess: ToolsAccess
  sealKeys: SealKeys
  gitRoot: string
  gitCopyBucket: GitCopyBucket
  gitCopyKey: GitCopyKey
  gitCopyUrl?: GitCopyUrl
  /** Each connector's double on this machine, for tests; never in production. */
  connectorOrigins?: ReadonlyMap<string, string>
  /** The installation's app at each OAuth connector; none, and no OAuth connector can be linked. */
  connectorApps?: ReadonlyMap<string, ConnectorApp>
  /**
   * A shorter clock for the automations, for tests; never in production, where
   * Mastra's scheduler ticks every 10 s and a run's turn has 15 minutes (step 24.2).
   */
  automationClock?: Readonly<{ schedulerTickMs: number; turnMs: number }>
  e2bApiKey: E2bApiKey
  machineTemplate: MachineTemplate
  installationId: InstallationId
  aws: AwsConfig
  /** The Mastra Studio of a Hub run on this machine; never set in production. */
  studio?: StudioConfig
}
type MigrateConfig = BaseConfig & { migrationDatabaseUrl: DatabaseUrl }

const Port = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(65535))
const Environment = z.object({
  CONEXUS_VERSION: Version,
  HUB_PORT: Port,
  LOG_LEVEL: z.enum(LOG_LEVELS),
  HUB_DATABASE_URL_FILE: z.string().min(1),
  HUB_MASTRA_DATABASE_URL_FILE: z.string().min(1),
})
const MigrationKey = z.object({ HUB_MIGRATION_DATABASE_URL_FILE: z.string().min(1) })
const ServeEnvironment = z.object({
  HUB_EDGE_PORT: Port,
  HUB_APPS_DOMAIN: AppsDomain,
  HUB_PUBLIC_ORIGIN: PublicOrigin,
  HUB_SESSION_SECRET_FILE: z.string().min(1),
  HUB_MAIL_API_URL: MailApiUrl,
  HUB_MAIL_FROM: Email,
  HUB_MAIL_TOKEN_FILE: z.string().min(1),
  HUB_NEON_API_URL: NeonApiUrl,
  HUB_NEON_ORG_ID: NeonOrgId,
  HUB_NEON_API_KEY_FILE: z.string().min(1),
  HUB_APP_LOGIN_KEY_FILE: z.string().min(1),
  HUB_CLOUDFLARE_API_URL: CloudflareApiUrl,
  HUB_CLOUDFLARE_ACCOUNT_ID: CloudflareName,
  HUB_APPS_NAMESPACE: CloudflareName,
  HUB_CLOUDFLARE_APPS_TOKEN_FILE: z.string().min(1),
  ...ToolsEnvironment.shape,
  HUB_SEAL_KEYS_FILE: z.string().min(1),
  ...GitEnvironment.shape,
  HUB_GIT_COPY_URL: GitCopyUrl.optional(),
  HUB_CONNECTOR_ORIGINS: ConnectorOrigins.optional(),
  HUB_CONNECTOR_APPS_FILE: z.string().min(1).optional(),
  ...MachineEnvironment.shape,
  ...AwsEnvironment.shape,
  ...StudioEnvironment.shape,
  ...BridgesEnvironment.shape,
})

function invalid(variables: string, reason?: string): Failure {
  return new Failure('CONFIG_INVALID', {
    details: reason === undefined ? { variables } : { variables, reason },
  })
}

function readSecret<T>(variable: string, path: string, parse: (value: string) => T): T {
  const value = readSecretFile(variable, path)
  try {
    return parse(value)
  } catch (cause) {
    throw new Failure('CONFIG_INVALID', { details: { variables: variable }, cause })
  }
}

function readUrl(variable: string, path: string): DatabaseUrl {
  return readSecret(variable, path, DatabaseUrl.parse)
}

function parsed<T extends z.ZodType>(schema: T, env: NodeJS.ProcessEnv): z.output<T> {
  const result = schema.safeParse(env)
  if (!result.success) throw invalid(variablesOf(result.error), z.prettifyError(result.error))
  return result.data
}

function variablesOf(error: z.ZodError): string {
  return [...new Set(error.issues.map((issue) => String(issue.path[0])))].join(',')
}

function baseConfig(data: z.output<typeof Environment>): BaseConfig {
  return {
    version: data.CONEXUS_VERSION,
    port: data.HUB_PORT,
    logLevel: data.LOG_LEVEL,
    databaseUrl: readUrl('HUB_DATABASE_URL_FILE', data.HUB_DATABASE_URL_FILE),
    mastraDatabaseUrl: readUrl('HUB_MASTRA_DATABASE_URL_FILE', data.HUB_MASTRA_DATABASE_URL_FILE),
  }
}

export function readConfig(mode: 'serve', env?: NodeJS.ProcessEnv, template?: URL): Config
export function readConfig(mode: 'migrate', env?: NodeJS.ProcessEnv): MigrateConfig
export function readConfig(mode: 'serve' | 'migrate', env = process.env, template?: URL) {
  const data = parsed(Environment, env)
  if (mode === 'migrate') {
    const path = parsed(MigrationKey, env).HUB_MIGRATION_DATABASE_URL_FILE
    return {
      ...baseConfig(data),
      migrationDatabaseUrl: readUrl('HUB_MIGRATION_DATABASE_URL_FILE', path),
    }
  }
  const serve = parsed(ServeEnvironment, env)
  if (serve.HUB_EDGE_PORT === data.HUB_PORT) throw invalid('HUB_EDGE_PORT', 'equals HUB_PORT')
  return {
    ...baseConfig(data),
    edgePort: serve.HUB_EDGE_PORT,
    appsDomain: serve.HUB_APPS_DOMAIN,
    publicOrigin: serve.HUB_PUBLIC_ORIGIN,
    sessionSecret: readSecret(
      'HUB_SESSION_SECRET_FILE',
      serve.HUB_SESSION_SECRET_FILE,
      SessionSecret.parse,
    ),
    mailApiUrl: serve.HUB_MAIL_API_URL,
    mailFrom: serve.HUB_MAIL_FROM,
    mailToken: readSecret('HUB_MAIL_TOKEN_FILE', serve.HUB_MAIL_TOKEN_FILE, MailToken.parse),
    neonApiUrl: serve.HUB_NEON_API_URL,
    neonOrgId: serve.HUB_NEON_ORG_ID,
    neonApiKey: readSecret('HUB_NEON_API_KEY_FILE', serve.HUB_NEON_API_KEY_FILE, NeonApiKey.parse),
    appLoginKey: readSecret(
      'HUB_APP_LOGIN_KEY_FILE',
      serve.HUB_APP_LOGIN_KEY_FILE,
      AppLoginKey.parse,
    ),
    cloudflareApiUrl: serve.HUB_CLOUDFLARE_API_URL,
    cloudflareAccountId: serve.HUB_CLOUDFLARE_ACCOUNT_ID,
    appsNamespace: serve.HUB_APPS_NAMESPACE,
    cloudflareAppsToken: readSecret(
      'HUB_CLOUDFLARE_APPS_TOKEN_FILE',
      serve.HUB_CLOUDFLARE_APPS_TOKEN_FILE,
      CloudflareAppsToken.parse,
    ),
    ...toolsConfigOf(serve, readSecretFile),
    ...bridgesOf(serve),
    sealKeys: readSecret('HUB_SEAL_KEYS_FILE', serve.HUB_SEAL_KEYS_FILE, parseSealKeys),
    gitRoot: serve.HUB_GIT_ROOT,
    gitCopyBucket: serve.HUB_GIT_COPY_BUCKET,
    gitCopyKey: readSecret('HUB_GIT_COPY_KEY_FILE', serve.HUB_GIT_COPY_KEY_FILE, GitCopyKey.parse),
    ...(serve.HUB_GIT_COPY_URL === undefined ? {} : { gitCopyUrl: serve.HUB_GIT_COPY_URL }),
    ...(serve.HUB_CONNECTOR_ORIGINS === undefined
      ? {}
      : { connectorOrigins: serve.HUB_CONNECTOR_ORIGINS }),
    ...(serve.HUB_CONNECTOR_APPS_FILE === undefined
      ? {}
      : {
          connectorApps: readSecret(
            'HUB_CONNECTOR_APPS_FILE',
            serve.HUB_CONNECTOR_APPS_FILE,
            ConnectorApps.parse,
          ),
        }),
    e2bApiKey: readSecret('HUB_E2B_API_KEY_FILE', serve.HUB_E2B_API_KEY_FILE, E2bApiKey.parse),
    machineTemplate: serve.HUB_E2B_TEMPLATE,
    installationId: serve.HUB_INSTALLATION_ID,
    aws: awsConfigOf(serve, env, template),
    ...studioOf(serve),
  }
}

function bridgesOf(serve: z.output<typeof ServeEnvironment>): { bridges?: BridgesConfig } {
  const bridges = bridgesConfigOf(serve, readSecretFile)
  if (bridges === 'PARTIAL') throw invalid('HUB_CLOUDFLARE_BRIDGES', 'all four or none')
  return bridges === undefined ? {} : { bridges }
}

function studioOf(serve: z.output<typeof ServeEnvironment>): { studio?: StudioConfig } {
  const studio = studioConfigOf(serve, serve.HUB_PUBLIC_ORIGIN)
  return studio === undefined ? {} : { studio }
}

const TestEnvironment = z.object({
  CONEXUS_TEST_DATABASE_URL: z.string().min(1),
  CONEXUS_TEST_RUNTIME_PASSWORD: z.string().min(1),
  CONEXUS_TEST_DATABASE_CONTAINER: z.string().min(1).optional(),
})

export function readTestDatabase(env = process.env): {
  ownerUrl: DatabaseUrl
  runtimePassword: string
  container: string | undefined
} {
  const parsed = TestEnvironment.safeParse(env)
  if (!parsed.success) throw invalid(variablesOf(parsed.error))
  return {
    ownerUrl: DatabaseUrl.parse(parsed.data.CONEXUS_TEST_DATABASE_URL),
    runtimePassword: parsed.data.CONEXUS_TEST_RUNTIME_PASSWORD,
    container: parsed.data.CONEXUS_TEST_DATABASE_CONTAINER,
  }
}
