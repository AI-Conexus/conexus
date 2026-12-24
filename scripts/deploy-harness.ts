import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { after } from 'node:test'

export const SECRETS = [
  'hub_session_secret',
  'hub_mail_token',
  'hub_neon_api_key',
  'hub_app_login_key',
  'hub_cloudflare_apps_token',
  'hub_tools_access_client_id',
  'hub_tools_access_client_secret',
  'hub_seal_keys',
  'hub_mastra_database_url',
  'hub_git_copy_key',
  'hub_e2b_api_key',
  'hub_connector_apps',
  'hub_aws_credentials',
]

const ROOT = resolve(import.meta.dirname, '..')
const DEPLOY = 'infra/deploy.sh'
const dirs: string[] = []
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

const STUB_DOCKER = `#!/bin/bash
echo "$* [HUB_IMAGE=\${HUB_IMAGE:-}] [HUB_E2B_TEMPLATE=\${HUB_E2B_TEMPLATE:-}]" >> "$CALLS"
[[ -n "\${STUB_HANG:-}" && "$*" == *"$STUB_HANG"* ]] && exec sleep 30
case "$*" in
  *" ps --quiet hub") echo "\${STUB_RUNNING_ID:-}" ;;
  "inspect --format {{.Config.Image}}"*) echo "\${STUB_RUNNING_IMAGE:-}" ;;
  "inspect --format {{.State.StartedAt}}"*) echo "2020-06-01T12:00:00.000000000Z" ;;
  "inspect --format {{range .Config.Env}}"*)
    echo "PATH=/usr/bin"; [ -n "\${STUB_RUNNING_ENV:-}" ] && echo "$STUB_RUNNING_ENV"; [ -n "\${STUB_RUNNING_TEMPLATE:-}" ] && echo "HUB_E2B_TEMPLATE=$STUB_RUNNING_TEMPLATE"; exit 0 ;;
  "image inspect"*) [ -n "\${STUB_INSPECT_STATUS:-}" ] && exit "$STUB_INSPECT_STATUS"
    case "$*" in *conexus.reseal*) echo "\${STUB_RESEAL_LABEL:-}" ;; *) echo "\${STUB_LABEL:-}" ;; esac ;;
  "image prune"*) exit "\${STUB_PRUNE_STATUS:-0}" ;;
  "pull --quiet"*) exit "\${STUB_PULL_STATUS:-0}" ;;
  *" run --rm migrate")
    n=$(( $(cat "$CALLS.migrate" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$CALLS.migrate"
    read -ra seq <<< "\${STUB_MIGRATE_SEQUENCE:-\${STUB_MIGRATE_STATUS:-0}}"
    exit "\${seq[$((n - 1))]:-\${seq[\${#seq[@]}-1]}}" ;;
  *" run --rm --no-deps hub node apps/server/src/main.ts reseal") exit "\${STUB_RESEAL_STATUS:-0}" ;;
  "run --rm --interactive --network none --user 0 --mount type=bind,source="*)
    # The container's script runs here on the planted folder; chown needs root, so only its call is logged.
    source="$SECRETS_DIR"
    script="\${*: -1}"; where=/run/secrets-dir; script="\${script//$where/$source}"; script="\${script//chown 1000:1000/true}"; app=/app/apps; script="\${script//$app/$REPO_ROOT/apps}"
    exec sh -c "$script" ;;
  "run --rm --network none --user 1000 --mount type=bind,source=/etc/conexus"*"/secrets/"*)
    [[ -n "\${STUB_MISSING_SECRET:-}" && "$*" == *"/\${STUB_MISSING_SECRET},"* ]] && exit 1; exit 0 ;;
  *" up "*) exit "\${STUB_UP_STATUS:-0}" ;;
esac
`

/** The template a Release built beside the image, and the one the running Hub was started with. */
export const NEW_TEMPLATE = 'conexus-builder:1111111'
export const OLD_TEMPLATE = 'conexus-builder:0000000'

export type Stub = {
  running?: string
  runningTemplate?: string
  labeled?: boolean
  resealLabeled?: boolean
  migrateStatus?: number
  migrateSequence?: string
  resealStatus?: number
  upStatus?: number
  pullStatus?: number
  pruneStatus?: number
  inspectStatus?: number
  /** A docker call whose arguments contain this text never answers, so only the script's bound ends it. */
  hang?: string
  missingSecret?: string
  /** `default` passes no HUB_ENV_FILE, so the script looks where the server keeps it. */
  hubEnv?: 'missing' | 'unreadable' | 'default'
  /** CONEXUS_ENV, `production` when not given; null leaves it unset. */
  environment?: string | null
  /** The environment's HUB_CONNECTOR_APPS, left unset when not given. */
  connectorApps?: string
  /** What `hub_connector_apps` holds before the deploy; none plants no file. */
  existingConnectorApps?: string
  /** The environment's HUB_CLOUDFLARE_BRIDGES_* values, by name; left unset when not given. */
  bridges?: Record<string, string>
  /** `NAME=value` lines the running Hub was started with, besides its template. */
  runningEnv?: string
  /** What `hub_cloudflare_bridges_token` holds before the deploy; none plants no file. */
  existingBridgesToken?: string
  /** An earlier deploy's secrets folder, for a second deploy on the same server. */
  secretsFrom?: string
  /** The folder the stub writes in does not exist, so the write fails. */
  secretsMissing?: boolean
  /** Calls `infra/deploy.sh` from the repository's root, as the workflows do. */
  fromRoot?: boolean
}

function stubEnv(stub: Stub, secrets: string): Record<string, string> {
  const running = stub.running
  const statuses = {
    STUB_MIGRATE_STATUS: stub.migrateStatus,
    STUB_RESEAL_STATUS: stub.resealStatus,
    STUB_UP_STATUS: stub.upStatus,
    STUB_PULL_STATUS: stub.pullStatus,
    STUB_PRUNE_STATUS: stub.pruneStatus,
  }
  return {
    ...Object.fromEntries(
      Object.entries(statuses).map(([name, code]) => [name, String(code ?? 0)]),
    ),
    STUB_RUNNING_ID: running === undefined ? '' : 'container-id',
    STUB_RUNNING_IMAGE: running ?? '',
    STUB_RUNNING_TEMPLATE: stub.runningTemplate ?? (running === undefined ? '' : OLD_TEMPLATE),
    STUB_LABEL: stub.labeled === false ? '' : '1',
    STUB_RESEAL_LABEL: stub.resealLabeled === false ? '' : '1',
    STUB_MIGRATE_SEQUENCE: stub.migrateSequence ?? '',
    STUB_INSPECT_STATUS: stub.inspectStatus === undefined ? '' : String(stub.inspectStatus),
    STUB_MISSING_SECRET: stub.missingSecret ?? '',
    STUB_HANG: stub.hang ?? '',
    SECRETS_DIR: secrets,
    REPO_ROOT: ROOT,
    ...(stub.connectorApps === undefined ? {} : { HUB_CONNECTOR_APPS: stub.connectorApps }),
    ...stub.bridges,
    STUB_RUNNING_ENV: stub.runningEnv ?? '',
    ...(stub.hang === undefined ? {} : { DEPLOY_WAIT_SECONDS: '1' }),
  }
}

/** Puts a secret the server held before the running Hub started. */
function plant(file: string, value: string) {
  writeFileSync(file, value, { mode: 0o400 })
  const before = new Date('2020-01-01T00:00:00Z')
  utimesSync(file, before, before)
}

function plantSecrets(dir: string, stub: Stub): string {
  if (stub.secretsFrom !== undefined) return stub.secretsFrom
  const secrets = join(dir, stub.secretsMissing ? 'absent' : 'secrets')
  if (stub.secretsMissing) return secrets
  mkdirSync(secrets)
  if (stub.existingConnectorApps !== undefined) {
    plant(join(secrets, 'hub_connector_apps'), stub.existingConnectorApps)
  }
  if (stub.existingBridgesToken !== undefined) {
    plant(join(secrets, 'hub_cloudflare_bridges_token'), stub.existingBridgesToken)
  }
  return secrets
}

export function deploy(
  argument: string,
  stub: Stub = {},
  template: string | null = argument === '--restart' ? null : NEW_TEMPLATE,
) {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-deploy-'))
  dirs.push(dir)
  mkdirSync(join(dir, 'bin'))
  writeFileSync(join(dir, 'bin/docker'), STUB_DOCKER)
  chmodSync(join(dir, 'bin/docker'), 0o755)
  const calls = join(dir, 'calls')
  const hubEnv = join(dir, 'hub.env')
  if (stub.hubEnv !== 'missing') writeFileSync(hubEnv, 'HUB_MAIL_FROM=a@b.test\n')
  if (stub.hubEnv === 'unreadable') chmodSync(hubEnv, 0o000)
  writeFileSync(calls, '')
  const secrets = plantSecrets(dir, stub)
  const args = template === null ? [argument] : [argument, template]
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) =>
        name !== 'CONEXUS_ENV' &&
        name !== 'HUB_CONNECTOR_APPS' &&
        !name.startsWith('HUB_CLOUDFLARE_BRIDGES_'),
    ),
  )
  const environment = stub.environment === undefined ? 'production' : stub.environment
  const run = spawnSync('bash', [stub.fromRoot ? DEPLOY : resolve(ROOT, DEPLOY), ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 60_000,
    env: {
      ...inherited,
      ...(environment === null ? {} : { CONEXUS_ENV: environment }),
      PATH: `${join(dir, 'bin')}${delimiter}${process.env.PATH}`,
      CALLS: calls,
      ...(stub.hubEnv === 'default' ? {} : { HUB_ENV_FILE: hubEnv }),
      MIGRATE_RETRY_SECONDS: '0',
      ...stubEnv(stub, secrets),
    },
  })
  const log = readFileSync(calls, 'utf8').split('\n').filter(Boolean)
  function count(text: string): number {
    return log.filter((call) => call.includes(text)).length
  }
  return { run, log, count, secrets }
}
