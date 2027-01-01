# syntax=docker/dockerfile:1
ARG CANEVIF_NODE_IMAGE=node:24-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6

ARG CANEVIF_RUNTIME_IMAGE=gcr.io/distroless/base-nossl-debian13@sha256:aab9cf53da97798026be648b5437aedac7ea65ef03cdc43b2a5f362e07f4f603

FROM ${CANEVIF_NODE_IMAGE} AS base
ARG TARGETPLATFORM
RUN ["node", "-e", "if (process.env.TARGETPLATFORM !== 'linux/amd64' || process.platform !== 'linux' || process.arch !== 'x64') { console.error('Canevif container build supports linux/amd64 only.'); process.exit(1); }"]
WORKDIR /opt/canevif

FROM base AS toolchain
RUN npm install --global pnpm@11.29.1 --ignore-scripts --no-audit --no-fund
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
COPY --from=build /opt/canevif/dist ./dist
COPY server ./server
# L’anglais des refus, pour un programme qui appelle l’API et pour les commandes : server/english.mjs.
COPY src/i18n/en/*.json ./src/i18n/en/
COPY scripts/prepare-organization-sso.mjs scripts/container-healthcheck.mjs scripts/container-storage.mjs ./scripts/
COPY LICENSE ./
COPY scripts/build-record.mjs /tmp/canevif-build-record.mjs
COPY scripts/third-party-notices.mjs /tmp/canevif-notices.mjs
RUN pnpm list --prod --depth Infinity --json > /tmp/canevif-dependencies.json \
    && node /tmp/canevif-notices.mjs < /tmp/canevif-dependencies.json \
    && node /tmp/canevif-build-record.mjs --container < /tmp/canevif-dependencies.json

RUN mkdir -p /var/lib/canevif && chgrp 0 /var/lib/canevif && chmod 2770 /var/lib/canevif

FROM gcr.io/distroless/cc-debian13@sha256:d3060f1f46d2e4b2e11b5dfc1244df4402ec9f3e3cc2ecca5eae6bd1ee76890a AS cc

FROM ${CANEVIF_RUNTIME_IMAGE} AS production
WORKDIR /opt/canevif
LABEL org.opencontainers.image.title="Canevif" \
    org.opencontainers.image.description="Collaborative whiteboard for workshops and projects" \
    org.opencontainers.image.source="https://github.com/jpfroud/canevif" \
    org.opencontainers.image.licenses="Unlicense"
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4173 \
    CANEVIF_SECURE_COOKIES=1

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

COPY --from=runtime-artifact /opt/canevif ./
COPY --from=base /usr/local/bin/node /usr/local/bin/node
COPY --from=base /usr/local/LICENSE ./licenses/NODE-LICENSE
COPY --from=runtime-artifact /var/lib/canevif /var/lib/canevif
USER 0:0
# La conversion de caractères de la glibc ne sert pas à Node, qui a la sienne. Ses modules sont retirés : CVE-2026-146838 vit dans l’un d’eux.
RUN ["/usr/local/bin/node", "-e", "const fs = require('node:fs'); fs.rmSync('/usr/lib/x86_64-linux-gnu/gconv', { recursive: true }); fs.chmodSync('/var/lib/canevif', 0o2770);"]
USER 1000:0
EXPOSE 4173
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD ["node", "scripts/container-healthcheck.mjs"]
CMD ["node", "--import", "./scripts/container-storage.mjs", "server/index.mjs"]
