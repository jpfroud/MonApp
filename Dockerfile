# syntax=docker/dockerfile:1
ARG MONAPP_NODE_IMAGE=node:24-trixie-slim@sha256:83079001d4ca6bf276035aa1c7b819b9542fc87a858a4fdc52ccc014bbf92143

ARG MONAPP_RUNTIME_IMAGE=gcr.io/distroless/cc-debian13@sha256:183a1ca2168a459d8579d0cbaa83b70e85a574616c44bee6f923f740f945756c

FROM ${MONAPP_NODE_IMAGE} AS base
WORKDIR /opt/monapp

FROM base AS toolchain
RUN npm install --global pnpm@11.25.0 --ignore-scripts --no-audit --no-fund
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

FROM toolchain AS build
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY tsconfig.json vite.config.mjs index.html embed.html ./
COPY public ./public
COPY src ./src
COPY server ./server
RUN pnpm build

FROM toolchain AS runtime-dependencies
RUN pnpm install --prod --frozen-lockfile --ignore-scripts

FROM runtime-dependencies AS runtime-artifact
COPY --from=build /opt/monapp/dist ./dist
COPY server ./server
COPY scripts/backup.mjs scripts/prepare-organization-sso.mjs scripts/prepare-facilitator-lock-return.mjs scripts/check-classification-rollback.mjs scripts/managed-release-preflight.mjs scripts/container-healthcheck.mjs scripts/container-storage.mjs ./scripts/
COPY scripts/build-record.mjs /tmp/monapp-build-record.mjs
RUN pnpm list --prod --depth Infinity --json > /tmp/monapp-dependencies.json \
    && node /tmp/monapp-build-record.mjs --container < /tmp/monapp-dependencies.json

RUN mkdir -p /var/lib/monapp && chgrp 0 /var/lib/monapp && chmod 2770 /var/lib/monapp

FROM ${MONAPP_RUNTIME_IMAGE} AS production
WORKDIR /opt/monapp
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4173 \
    MONAPP_DB=/var/lib/monapp/monapp.sqlite \
    MONAPP_SECURE_COOKIES=1

COPY --from=runtime-artifact /opt/monapp ./
COPY --from=base /usr/local/bin/node /usr/local/bin/node
COPY --from=runtime-artifact /var/lib/monapp /var/lib/monapp
USER 0:0
RUN ["/usr/local/bin/node", "-e", "require('node:fs').chmodSync('/var/lib/monapp', 0o2770)"]
USER 1000:0
EXPOSE 4173
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD ["node", "scripts/container-healthcheck.mjs"]
CMD ["node", "--import", "./scripts/container-storage.mjs", "server/index.mjs"]
