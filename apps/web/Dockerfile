# Pinned by digest: a tag can later point to a different image. Dependabot updates
# the tag and the digest together.
FROM node:24.22.3-alpine3.24@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS build
WORKDIR /app
# Copying these first keeps the install cached while only source files change.
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.js ./
COPY src ./src
RUN npm run build

# Only the built files reach this image: no Node.js, no source and no packages.
# This nginx variant runs as an ordinary user and listens on port 8080.
FROM nginxinc/nginx-unprivileged:1.30.6-alpine3.24-slim@sha256:5d8bb9437d74a600ec5dbf90c035451c724dc33eac8d3a71078f6f8612c345f6

# TEMPORARY: security fixes that no published base image contains yet. nginx comes
# from nginx.org's own package repository, whose signing key the base image already
# trusts. Dependabot does not update the nginx version below.
# The first command stops the build once the base image has this nginx or a newer
# one, because installing the pinned version would then downgrade it. Remove this
# whole block when that happens.
USER 0
RUN current="$(nginx -v 2>&1)" && current="${current##*/}" \
  && if [ "$(apk version -t "$current" 1.30.8)" != "<" ]; then \
    echo "The base image has nginx $current: remove the temporary block" >&2; exit 1; \
  fi \
  && apk upgrade --no-cache \
  && apk add --no-cache \
    --repository "https://nginx.org/packages/alpine/v$(cut -d. -f1,2 /etc/alpine-release)/main" \
    nginx=1.30.8-r1 \
  # The package's new default configuration; the unprivileged one is kept.
  && rm -f /etc/nginx/*.apk-new /etc/nginx/conf.d/*.apk-new

# Where /api is forwarded to. It is filled into the config when the container
# starts. The filter keeps nginx variables such as $uri from being replaced.
ENV API_UPSTREAM=http://api:3000 \
  NGINX_ENVSUBST_FILTER=^API_

COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html

# A numeric id lets Kubernetes verify that the user is not root.
USER 101:101
EXPOSE 8080

HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/healthz"]
