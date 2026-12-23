# syntax=docker/dockerfile:1
ARG MONAPP_NODE_IMAGE=node:24-trixie-slim@sha256:83079001d4ca6bf276035aa1c7b819b9542fc87a858a4fdc52ccc014bbf92143

ARG MONAPP_RUNTIME_IMAGE=gcr.io/distroless/base-nossl-debian13@sha256:aab9cf53da97798026be648b5437aedac7ea65ef03cdc43b2a5f362e07f4f603

FROM ${MONAPP_NODE_IMAGE} AS base
ARG TARGETPLATFORM
RUN ["node", "-e", "if (process.env.TARGETPLATFORM !== 'linux/amd64' || process.platform !== 'linux' || process.arch !== 'x64') { console.error('MonApp container build supports linux/amd64 only.'); process.exit(1); }"]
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
COPY scripts/backup.mjs scripts/migrate-account-color-palette.mjs scripts/migrate-facilitator-lock-v3.mjs scripts/migrate-visitor-history-v13.mjs scripts/migrate-workspace-administration.mjs scripts/prepare-organization-sso.mjs scripts/prepare-facilitator-lock-return.mjs scripts/check-classification-rollback.mjs scripts/managed-release-preflight.mjs scripts/container-healthcheck.mjs scripts/container-storage.mjs ./scripts/
COPY scripts/build-record.mjs /tmp/monapp-build-record.mjs
RUN pnpm list --prod --depth Infinity --json > /tmp/monapp-dependencies.json \
    && node /tmp/monapp-build-record.mjs --container < /tmp/monapp-dependencies.json

RUN mkdir -p /var/lib/monapp && chgrp 0 /var/lib/monapp && chmod 2770 /var/lib/monapp

FROM gcr.io/distroless/cc-debian13@sha256:183a1ca2168a459d8579d0cbaa83b70e85a574616c44bee6f923f740f945756c AS cc

FROM ${MONAPP_RUNTIME_IMAGE} AS production
WORKDIR /opt/monapp
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4173 \
    MONAPP_DB=/var/lib/monapp/monapp.sqlite \
    MONAPP_SECURE_COOKIES=1

# Complete non-directory entries of the three signed Debian amd64 package layers.
COPY --parents --from=cc [ \
    "/./usr/lib/x86_64-linux-gnu/libgcc_s.so.1", \
    "/./usr/lib/x86_64-linux-gnu/libstdc++.so.6", \
    "/./usr/lib/x86_64-linux-gnu/libstdc++.so.6.0.33", \
    "/./usr/share/doc/gcc-14-base/README.Debian.amd64.gz", \
    "/./usr/share/doc/gcc-14-base/TODO.Debian", \
    "/./usr/share/doc/gcc-14-base/changelog.Debian.gz", \
    "/./usr/share/doc/gcc-14-base/copyright", \
    "/./usr/share/doc/libgcc-s1", \
    "/./usr/share/doc/libstdc++6", \
    "/./usr/share/gcc/python/libstdcxx/__init__.py", \
    "/./usr/share/gcc/python/libstdcxx/v6/__init__.py", \
    "/./usr/share/gcc/python/libstdcxx/v6/printers.py", \
    "/./usr/share/gcc/python/libstdcxx/v6/xmethods.py", \
    "/./usr/share/gdb/auto-load/usr/lib/x86_64-linux-gnu/libstdc++.so.6.0.33-gdb.py", \
    "/./usr/share/lintian/overrides/libgcc-s1", \
    "/./var/lib/dpkg/status.d/gcc-14-base", \
    "/./var/lib/dpkg/status.d/gcc-14-base.md5sums", \
    "/./var/lib/dpkg/status.d/libgcc-s1", \
    "/./var/lib/dpkg/status.d/libgcc-s1.md5sums", \
    "/./var/lib/dpkg/status.d/libstdc++6", \
    "/./var/lib/dpkg/status.d/libstdc++6.md5sums", \
    "/" ]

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
