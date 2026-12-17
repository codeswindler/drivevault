# syntax=docker/dockerfile:1.7
# DriveVault portal (static React build) served by unprivileged nginx, which also
# proxies /api to the API service. Build from the repository root:
#   docker build -f artifacts/logbook-portal/Dockerfile -t drivevault/portal .

FROM node:24-bookworm-slim AS build
WORKDIR /src
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile --filter "@workspace/logbook-portal..." \
 && pnpm --filter @workspace/logbook-portal run build

FROM nginxinc/nginx-unprivileged:1.29-alpine
LABEL org.opencontainers.image.title="drivevault-portal" \
      org.opencontainers.image.source="https://github.com/codeswindler/drivevault"
# Pick up Alpine security fixes published after the base image was built.
USER root
RUN apk upgrade --no-cache && mkdir -p /etc/nginx/templates
COPY --chmod=0444 artifacts/logbook-portal/docker/nginx.conf.template /etc/nginx/templates/default.conf.template
# Owned by root and not writable by the nginx user, so a compromised worker cannot alter the site.
COPY --from=build /src/artifacts/logbook-portal/dist/public /usr/share/nginx/html
ENV API_UPSTREAM=http://drivevault-api:8080
USER 101
EXPOSE 8080
