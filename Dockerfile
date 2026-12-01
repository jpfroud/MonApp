# syntax=docker/dockerfile:1
ARG MONAPP_NODE_IMAGE=node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530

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

FROM base AS production
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4173 \
    MONAPP_DB=/var/lib/monapp/monapp.sqlite \
    MONAPP_SECURE_COOKIES=1

COPY --from=runtime-artifact /opt/monapp ./
RUN mkdir -p /var/lib/monapp && chgrp 0 /var/lib/monapp && chmod 2770 /var/lib/monapp

USER 1000:0
EXPOSE 4173
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD ["node", "scripts/container-healthcheck.mjs"]
CMD ["node", "--import", "./scripts/container-storage.mjs", "server/index.mjs"]
