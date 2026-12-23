# shellcheck shell=bash
# The one owner of CONEXUS_ENV, read with `source ./environment.sh` from infra/. There is no default:
# a call that forgets it must never fall on production.
case "${CONEXUS_ENV:-}" in
  production)
    export CONEXUS_ETC=/etc/conexus
    compose=(docker compose --file compose.yaml)
    ;;
  teste)
    export CONEXUS_ETC=/etc/conexus-teste
    compose=(docker compose --file compose.yaml --file compose.teste.yaml)
    ;;
  *)
    echo "unknown CONEXUS_ENV: ${CONEXUS_ENV:-}; set production or teste" >&2
    exit 1
    ;;
esac
if [ -n "${HUB_CLOUDFLARE_BRIDGES_ACCOUNT_ID:-}" ]; then
  compose+=(--file compose.bridges.yaml)
fi
