# syntax=mirror.gcr.io/docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183
# The pnpm of package.json's packageManager (12.26.0), bound into the install steps from this
# image and kept out of every layer.
ARG PNPM_IMAGE=ghcr.io/pnpm/pnpm@sha256:a786cedd8eb12b4952d107fc1fd803b1f5dbd09bbe6b3ff324bdbabcb582e842
ARG NODE_IMAGE=mirror.gcr.io/library/node:24-slim@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20
ARG PYTHON_IMAGE=mirror.gcr.io/library/python:3.13-slim@sha256:7249d5587b78209a006dc4a3b5340678f84ea729239193aa559962cd8c1fce50
ARG UV_IMAGE=ghcr.io/astral-sh/uv:0.13.9@sha256:d3b601f0c7b118bc1753febf7c41cc80981df678445e0254284eecf84db79a7d

# The bridge's client (decision 0092): one fixed release, checked against the sha256 its release page
# prints, so a changed binary stops the build. It runs only in a round that reaches a database
# through a bridge, as the task's child.
ARG CLOUDFLARED_VERSION=2026.12.2
ARG CLOUDFLARED_SHA256=758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2

FROM ${UV_IMAGE} AS uv

FROM ${PNPM_IMAGE} AS pnpm

FROM ${NODE_IMAGE} AS adapter
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/app-dispatcher/package.json apps/app-dispatcher/
COPY apps/extraction/tap/package.json apps/extraction/tap/
COPY packages/contracts/package.json packages/contracts/
COPY packages/app-contract/package.json packages/app-contract/
COPY packages/connector-sdk/package.json packages/connector-sdk/
COPY packages/connectors/package.json packages/connectors/
COPY packages/app-sdk/package.json packages/app-sdk/
COPY infra/aws/package.json infra/aws/
# Node refuses .ts files under node_modules, so the kit stays linked to its folder, as in the Hub's image.
RUN --mount=type=bind,from=pnpm,source=/opt/pnpm,target=/opt/pnpm --mount=type=cache,id=pnpm,target=/var/cache/pnpm \
  /opt/pnpm/pnpm install --store-dir /var/cache/pnpm --frozen-lockfile --prod --no-optional --filter @conexus/tap...
COPY packages/connector-sdk packages/connector-sdk
COPY packages/connectors packages/connectors
COPY apps/extraction/tap apps/extraction/tap

# dbt-athena holds mmh3 below 4.2, which has no wheel for Python 3.13: only this stage has a compiler.
FROM ${PYTHON_IMAGE} AS python-deps
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev && rm -rf /var/lib/apt/lists/*
WORKDIR /app/apps/extraction
COPY apps/extraction/pyproject.toml apps/extraction/uv.lock ./
RUN --mount=from=uv,source=/uv,target=/usr/local/bin/uv \
  UV_PYTHON_DOWNLOADS=never uv sync --frozen --no-dev --no-install-project

FROM ${PYTHON_IMAGE} AS cloudflared
ARG CLOUDFLARED_VERSION
ARG CLOUDFLARED_SHA256
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*
RUN curl --fail --silent --show-error --location --output /cloudflared \
    "https://github.com/cloudflare/cloudflared/releases/download/${CLOUDFLARED_VERSION}/cloudflared-linux-amd64" \
  && echo "${CLOUDFLARED_SHA256}  /cloudflared" | sha256sum --check - \
  && chmod 755 /cloudflared

FROM ${PYTHON_IMAGE}
COPY --from=adapter /usr/local/bin/node /usr/local/bin/node
COPY --from=adapter /app /app
WORKDIR /app/apps/extraction
COPY apps/extraction/pyproject.toml apps/extraction/uv.lock ./
COPY --from=python-deps /app/apps/extraction/.venv .venv
COPY apps/extraction/meltano.yml ./
COPY apps/extraction/contract contract
COPY apps/extraction/src src
RUN --mount=from=uv,source=/uv,target=/usr/local/bin/uv \
  UV_PYTHON_DOWNLOADS=never uv sync --frozen --no-dev \
  && printf '#!/bin/sh\nexec node /app/apps/extraction/tap/src/tap.ts "$@"\n' > /usr/local/bin/tap-conexus \
  && chmod 755 /usr/local/bin/tap-conexus \
  && useradd --create-home copia
COPY --from=cloudflared /cloudflared /usr/local/bin/cloudflared
# libpq words its refusals by the locale: the tap reads two of them (database_tap.py, code_of).
ENV PATH=/app/apps/extraction/.venv/bin:$PATH LC_MESSAGES=C
USER copia
ENTRYPOINT ["conexus-copy"]
