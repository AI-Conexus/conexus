# syntax=docker/dockerfile:1
ARG NODE_IMAGE=node:24-slim@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20

FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/agents/package.json packages/agents/
COPY packages/client/package.json packages/client/
COPY packages/hub-api/package.json packages/hub-api/
COPY packages/app-contract/package.json packages/app-contract/
COPY packages/connectors/package.json packages/connectors/
COPY packages/app/package.json packages/app/
COPY packages/app-authoring/package.json packages/app-authoring/
COPY apps/edge/package.json apps/edge/
COPY infra/aws/package.json infra/aws/
RUN npm ci --no-audit --no-fund
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/web apps/web
COPY apps/server apps/server
RUN npm run build -w @conexus/web && npm run build -w @conexus/server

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
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/agents/package.json packages/agents/
COPY packages/client/package.json packages/client/
COPY packages/hub-api/package.json packages/hub-api/
COPY packages/app-contract/package.json packages/app-contract/
COPY packages/connectors/package.json packages/connectors/
COPY packages/app/package.json packages/app/
COPY packages/app-authoring/package.json packages/app-authoring/
COPY apps/edge/package.json apps/edge/
COPY infra/aws/package.json infra/aws/
# Node refuses .ts files under node_modules, so the workspace packages stay linked to their folders.
RUN npm ci --omit=dev --omit=optional --no-audit --no-fund -w @conexus/server && npm cache clean --force
COPY packages/agents packages/agents
COPY packages/hub-api packages/hub-api
COPY packages/app-contract packages/app-contract
COPY packages/connectors packages/connectors
COPY packages/app packages/app
COPY packages/app-authoring packages/app-authoring
COPY apps/server apps/server
# The lake's template: its sha-256 is the version the Hub asks CloudFormation for. The CDK stays out.
COPY infra/aws/lake.template.json infra/aws/
COPY --from=build /app/apps/web/dist apps/web/dist
COPY --from=build /app/apps/server/src/hub/identity/invitation-render.mjs apps/server/src/hub/identity/invitation-render.mjs
COPY --from=build /app/apps/server/src/hub/notifications/notification-render.mjs apps/server/src/hub/notifications/notification-render.mjs
COPY --from=build /app/apps/server/src/hub/treatment/trino-parser.mjs apps/server/src/hub/treatment/trino-parser.mjs
USER node
EXPOSE 8080
# 4096 MiB of heap: half the 8 GB host, beside the kernel, Docker and cloudflared. V8's
# default there is about 2 GB, which a long Builder turn reached (2026-10-31).
CMD ["node", "--max-old-space-size=4096", "apps/server/src/main.ts"]
