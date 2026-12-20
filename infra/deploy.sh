#!/usr/bin/env bash
# Keeps no state: the image and the Builder's template that run are read from Docker, so running it
# again with the same pair changes nothing. The template travels with the image (a Release builds
# both from one commit); without one, the running Hub's template stays.
set -euo pipefail

usage="usage: deploy.sh <image reference by digest> [<template>] | deploy.sh --restart [<template>]"
mode="${1:?$usage}"
requested_template="${2:-}"
cd "$(dirname "$0")"
source ./environment.sh
# MachineTemplate's rule (packages/agents/src/e2b/name.ts): E2B's `name:tag`, tag required.
template_pattern='^[a-z0-9][a-z0-9-]{0,62}:[a-z0-9][a-z0-9._-]{0,127}$'

# Every phase says what it starts before it starts, on stderr like the other messages, so a hang in
# the job's log ends on the line of the step that did not return.
phase() {
  echo "deploy: $*" >&2
}

# A call to the Docker engine that waits a bounded time. The 90 s are the wait the script already
# gives the Hub to answer. `docker pull` gets 120 s: the whole silent window before migrate, which
# holds the pull and the 12 secret checks, took 38 to 64 s in the seven Publish runs before v0.24.45
# (run 42316345546 sat 600 s there), so 120 s is about twice the worst and still a quarter of the
# job's 10 minutes. A call that ends without answering says so, and the script ends with it.
# DEPLOY_WAIT_SECONDS shortens every bound, only so scripts/deploy-phases.test.ts waits for real.
bounded() {
  local seconds="${DEPLOY_WAIT_SECONDS:-$1}" status=0
  shift
  timeout "$seconds" "$@" || status=$?
  if [ "$status" -eq 124 ]; then
    echo "no answer in $seconds s: $*" >&2
  fi
  return "$status"
}

# Compose needs both variables to read the file, and `ps` uses neither value.
running_id() {
  HUB_IMAGE=ps-only HUB_E2B_TEMPLATE=ps-only bounded 90 "${compose[@]}" ps --quiet hub
}

running_template() {
  bounded 90 docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$1" | sed -n 's/^HUB_E2B_TEMPLATE=//p'
}

# The label's value, or empty when the image has none; a call with no answer ends the script, so a
# silent engine never reads as "no label" and skips a migration.
image_label() {
  bounded 90 docker image inspect --format "{{ index .Config.Labels \"$2\" }}" "$1"
}

migrate_if_labeled() {
  local image="$1" label
  phase "reading the migrate label of $image"
  label="$(image_label "$image" conexus.migrate)"
  if [ "$label" != "1" ]; then
    echo "no migrations in: $image"
    return 0
  fi
  # Status 75 is `migrate` saying the lock was busy or the connection was lost (MIGRATE_RETRY_EXIT);
  # the migrations are one transaction, so a try again repeats them whole. The 3 attempts and the
  # 10 s pause are strong_migrations' example (lock_timeout_retries 3, lock_timeout_retry_delay 10 s,
  # README.md:1030-1048); here 3 attempts in all. The 120 s is the server's 60 s
  # transaction limit plus the worst boot seen (~8 s), with margin; the server ends the SQL by itself.
  local attempt=1 status
  while true; do
    status=0
    phase "migrating with $image, attempt $attempt of 3 (up to 120 s)"
    HUB_IMAGE="$image" HUB_E2B_TEMPLATE="$template" timeout 120 "${compose[@]}" run --rm migrate || status=$?
    if [ "$status" -eq 0 ]; then
      return 0
    fi
    if [ "$status" -ne 75 ] || [ "$attempt" -ge 3 ]; then
      echo "migration failed: $image" >&2
      return 1
    fi
    echo "migration will be tried again: attempt $attempt of 3 did not finish" >&2
    sleep "${MIGRATE_RETRY_SECONDS:-10}"
    attempt=$((attempt + 1))
  done
}

# After migrate: every model account's credential moves to the seal key file's last line (S32).
# A release before step 11 has no reseal command, so Voltar atrás to it skips this (0035).
reseal_if_labeled() {
  local image="$1" label
  phase "reading the reseal label of $image"
  label="$(image_label "$image" conexus.reseal)"
  if [ "$label" != "1" ]; then
    echo "no reseal in: $image"
    return 0
  fi
  phase "resealing with $image (up to 120 s)"
  if ! HUB_IMAGE="$image" HUB_E2B_TEMPLATE="$template" timeout 120 "${compose[@]}" run --rm --no-deps hub node apps/server/src/main.ts reseal; then
    echo "reseal failed: $image" >&2
    return 1
  fi
}

# The secrets folder is root's alone, so Docker reads the file, as the Hub's user, inside the image.
require_secret() {
  local image="$1" name="$2"
  phase "checking the secret $name in $image"
  local status=0
  bounded 90 docker run --rm --network none --user 1000 \
    --mount "type=bind,source=$CONEXUS_ETC/secrets/$name,target=/run/check,readonly" \
    --entrypoint test "$image" -s /run/check || status=$?
  # 124 is Docker not answering, which `bounded` already said: the secret may well be there.
  if [ "$status" -eq 124 ]; then
    return 124
  fi
  if [ "$status" -ne 0 ]; then
    echo "missing secret: $name; write $CONEXUS_ETC/secrets/$name first" >&2
    return 1
  fi
}

# The connector app keys live in the publishing environment's secret HUB_CONNECTOR_APPS, so a new
# app needs no hand edit on the server. Absent or empty leaves the file the server holds. The
# folder is root's alone, so Docker writes it as root inside the image, with the value on stdin
# (never in an argument or the log). The temp file and the rename share one folder: the Hub never
# reads a half-written file. The value is never echoed.
write_connector_apps() {
  local image="$1" status=0
  if [ -z "${HUB_CONNECTOR_APPS:-}" ]; then
    echo "deploy: HUB_CONNECTOR_APPS not set in this environment; hub_connector_apps stays as the server holds it" >&2
    return 0
  fi
  phase "writing hub_connector_apps from HUB_CONNECTOR_APPS"
  printf '%s\n' "$HUB_CONNECTOR_APPS" | bounded 90 docker run --rm --interactive --network none --user 0 \
    --mount "type=bind,source=$CONEXUS_ETC/secrets,target=/run/secrets-dir" \
    --entrypoint sh "$image" -c 'umask 077 && cat > /run/secrets-dir/.hub_connector_apps.tmp && chown 1000:1000 /run/secrets-dir/.hub_connector_apps.tmp && chmod 0400 /run/secrets-dir/.hub_connector_apps.tmp && mv -f /run/secrets-dir/.hub_connector_apps.tmp /run/secrets-dir/hub_connector_apps' || status=$?
  if [ "$status" -ne 0 ]; then
    echo "could not write hub_connector_apps" >&2
    return 1
  fi
}

require_secrets() {
  local name
  for name in hub_session_secret hub_mail_token hub_neon_api_key hub_app_login_key hub_cloudflare_apps_token hub_tools_access_client_id hub_tools_access_client_secret hub_seal_keys hub_mastra_database_url hub_git_copy_key hub_e2b_api_key hub_connector_apps hub_aws_credentials; do
    require_secret "$1" "$name"
  done
}

# Compose reads `env_file` itself, as the user that runs this script, and `ps` below needs it too.
# environment.sh fixes the path; HUB_ENV_FILE exists only so scripts/deploy.test.ts can plant one.
require_hub_env() {
  local file="${HUB_ENV_FILE:-$CONEXUS_ETC/hub.env}"
  if ! { : < "$file"; } 2> /dev/null; then
    echo "missing or unreadable hub.env: $file; write it first, readable by $(id -un)" >&2
    return 1
  fi
}

phase "checking hub.env"
require_hub_env
phase "looking for the running Hub"
id="$(running_id)"
previous=""
previous_template=""
if [ -n "$id" ]; then
  phase "reading the image and the template of the running Hub"
  previous="$(bounded 90 docker inspect --format '{{.Config.Image}}' "$id")"
  previous_template="$(running_template "$id")"
fi
template="${requested_template:-$previous_template}"

if [ "$mode" = "--restart" ] && [ -z "$previous" ]; then
  echo "no Hub is running" >&2
  exit 1
fi
if [ -z "$template" ]; then
  echo "no template: name the Builder's template, for no running Hub has one to keep" >&2
  exit 1
fi
if ! [[ $template =~ $template_pattern ]]; then
  echo "not a template name:tag: $template" >&2
  exit 1
fi

if [ "$mode" = "--restart" ]; then
  phase "restarting $previous"
  write_connector_apps "$previous"
  require_secrets "$previous"
  migrate_if_labeled "$previous"
  reseal_if_labeled "$previous"
  phase "recreating the Hub from $previous with $template (up to 90 s to be healthy)"
  if HUB_IMAGE="$previous" HUB_E2B_TEMPLATE="$template" "${compose[@]}" up --detach --wait --wait-timeout 90 --force-recreate --no-deps hub; then
    echo "restarted: $previous with $template"
    exit 0
  fi
  echo "not healthy after the restart: $previous; run Voltar atrás to start an earlier release" >&2
  exit 1
fi

image="$mode"
if [ "$previous" = "$image" ] && [ "$previous_template" = "$template" ]; then
  echo "already running: $image with $template"
  exit 0
fi

phase "pulling $image (up to 120 s)"
bounded 120 docker pull --quiet "$image" > /dev/null
write_connector_apps "$image"
require_secrets "$image"
migrate_if_labeled "$image"
reseal_if_labeled "$image"

phase "starting the Hub from $image with $template (up to 90 s to be healthy)"
if HUB_IMAGE="$image" HUB_E2B_TEMPLATE="$template" "${compose[@]}" up --detach --wait --wait-timeout 90; then
  echo "live: $image with $template"
  # The Hub is already live, so a clean-up that fails or hangs says so and leaves the deploy green.
  # 120 s, like the pull: the first run removes every image the deploys left behind, later ones
  # only what has gone unused for 48 h. A rollback pulls by digest, so it never needs a local copy.
  phase "removing images unused for 48 h (up to 120 s)"
  bounded 120 docker image prune --all --force --filter until=48h > /dev/null ||
    echo "clean-up of old images failed; the deploy stands: $image with $template" >&2
  exit 0
fi

echo "not healthy: $image with $template" >&2
if [ -n "$previous" ]; then
  phase "going back to $previous with $previous_template (up to 90 s to be healthy)"
  HUB_IMAGE="$previous" HUB_E2B_TEMPLATE="$previous_template" "${compose[@]}" up --detach --wait --wait-timeout 90
  echo "back to: $previous with $previous_template" >&2
fi
exit 1
