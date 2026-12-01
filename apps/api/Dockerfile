# Pinned by digest: a tag can later point to a different image. Dependabot updates
# the tag and the digest together.
FROM node:24.22.3-alpine3.24@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS base
WORKDIR /app

# TEMPORARY: security fixes of Alpine packages that no published base image contains
# yet. Both images that are published start from this stage. Remove the line once the
# pinned image scans clean without it.
RUN apk upgrade --no-cache

# All dependencies, including the Prisma CLI that generates the database client.
FROM base AS dependencies
# Copying these first keeps the install cached while only source files change.
COPY package.json package-lock.json prisma.config.js ./
COPY prisma/schema.prisma ./prisma/
RUN npm ci --no-audit --no-fund

# Applies migrations (and can seed demo data), then exits. It is a separate image
# so the Prisma CLI never ships with the running API.
FROM dependencies AS migrate
ENV CHECKPOINT_DISABLE=1
COPY prisma ./prisma
COPY src ./src
# Prisma is started directly, so npm and the other package managers bundled with
# the Node image are only vulnerable code that never runs.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx \
  /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-*
USER 1000:1000
CMD ["node_modules/.bin/prisma", "migrate", "deploy"]

# Only what the API needs at run time. Install scripts are skipped because bcrypt
# ships prebuilt binaries and the Prisma client is copied from the stage above.
# @prisma/client names the whole Prisma CLI as an optional peer. npm only leaves it
# out when optional and peer packages are omitted as well; every package the API
# really uses is a normal dependency.
FROM base AS production-dependencies
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional --omit=peer --ignore-scripts --no-audit --no-fund
COPY --from=dependencies /app/node_modules/.prisma ./node_modules/.prisma

# The last stage is what a build without --target produces.
FROM base AS runtime
ENV NODE_ENV=production

# The API never installs packages, so the package managers are only attack surface.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx \
  /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-*

# Files stay owned by root, so the application user can read but not change them.
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src

# A numeric id lets Kubernetes verify that the user is not root.
USER 1000:1000
EXPOSE 3000

HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health/live').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

# Started without npm or a shell, so SIGTERM from "docker stop" reaches Node.
CMD ["node", "src/server.js"]
