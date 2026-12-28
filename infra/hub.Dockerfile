# syntax=mirror.gcr.io/docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183
# The pnpm of package.json's packageManager (12.26.0), bound into the install steps from this
# image and kept out of every layer.
ARG PNPM_IMAGE=ghcr.io/pnpm/pnpm@sha256:a786cedd8eb12b4952d107fc1fd803b1f5dbd09bbe6b3ff324bdbabcb582e842
ARG NODE_IMAGE=mirror.gcr.io/library/node:24-slim@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20

FROM ${PNPM_IMAGE} AS pnpm

FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/agents/package.json packages/agents/
COPY packages/client/package.json packages/client/
COPY packages/contracts/package.json packages/contracts/
COPY packages/app-contract/package.json packages/app-contract/
COPY packages/connector-sdk/package.json packages/connector-sdk/
COPY packages/connectors/package.json packages/connectors/
COPY packages/app-sdk/package.json packages/app-sdk/
COPY packages/app-authoring/package.json packages/app-authoring/
COPY packages/evals/package.json packages/evals/
COPY apps/app-dispatcher/package.json apps/app-dispatcher/
COPY infra/aws/package.json infra/aws/
RUN --mount=type=bind,from=pnpm,source=/opt/pnpm,target=/opt/pnpm --mount=type=cache,id=pnpm,target=/var/cache/pnpm \
  /opt/pnpm/pnpm install --store-dir /var/cache/pnpm --frozen-lockfile
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/web apps/web
COPY apps/server apps/server
RUN --mount=type=bind,from=pnpm,source=/opt/pnpm,target=/opt/pnpm \
  /opt/pnpm/pnpm --filter @conexus/web run build && /opt/pnpm/pnpm --filter @conexus/server run build

FROM ${NODE_IMAGE} AS prod-deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/agents/package.json packages/agents/
COPY packages/client/package.json packages/client/
COPY packages/contracts/package.json packages/contracts/
COPY packages/app-contract/package.json packages/app-contract/
COPY packages/connector-sdk/package.json packages/connector-sdk/
COPY packages/connectors/package.json packages/connectors/
COPY packages/app-sdk/package.json packages/app-sdk/
COPY packages/app-authoring/package.json packages/app-authoring/
COPY packages/evals/package.json packages/evals/
COPY apps/app-dispatcher/package.json apps/app-dispatcher/
COPY infra/aws/package.json infra/aws/
RUN --mount=type=bind,from=pnpm,source=/opt/pnpm,target=/opt/pnpm --mount=type=cache,id=pnpm,target=/var/cache/pnpm \
  /opt/pnpm/pnpm install --store-dir /var/cache/pnpm --frozen-lockfile --prod --no-optional --filter @conexus/server...

FROM ${NODE_IMAGE}
ARG CONEXUS_VERSION
LABEL conexus.migrate=1 conexus.reseal=1
ENV CONEXUS_VERSION=${CONEXUS_VERSION} \
    HUB_PORT=8080 \
    HUB_EDGE_PORT=8081 \
    LOG_LEVEL=info
# git keeps each app's repository (decision 0051); its folder is the named volume of compose.yaml,
# owned by the Hub's user so a new volume starts writable.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /var/lib/conexus/git && chown node:node /var/lib/conexus/git
WORKDIR /app
# Node refuses .ts files under node_modules, so the workspace packages stay linked to their folders.
COPY --from=prod-deps /app/node_modules node_modules
COPY packages/agents packages/agents
COPY packages/contracts packages/contracts
COPY packages/app-contract packages/app-contract
COPY packages/connector-sdk packages/connector-sdk
COPY packages/connectors packages/connectors
COPY packages/app-sdk packages/app-sdk
COPY packages/app-authoring packages/app-authoring
COPY packages/evals packages/evals
COPY apps/server apps/server
# The lake's template: its sha-256 is the version the Hub asks CloudFormation for. The CDK stays out.
COPY infra/aws/lake.template.json infra/aws/
COPY --from=build /app/apps/web/dist apps/web/dist
COPY --from=build /app/apps/server/src/platform/identity/invitation-render.mjs apps/server/src/platform/identity/invitation-render.mjs
COPY --from=build /app/apps/server/src/platform/notifications/notification-render.mjs apps/server/src/platform/notifications/notification-render.mjs
COPY --from=build /app/apps/server/src/modules/lakehouse/transformation/trino-parser.mjs apps/server/src/modules/lakehouse/transformation/trino-parser.mjs
USER node
EXPOSE 8080
# 4096 MiB of heap: half the 8 GB host, beside the kernel, Docker and cloudflared. V8's
# default there is about 2 GB, which a long Builder turn reached (2026-10-31).
# --import: recording starts before the libraries it watches are loaded (decision 0097).
CMD ["node", "--max-old-space-size=4096", "--import", "./apps/server/src/tracing-register.ts", "apps/server/src/main.ts"]
