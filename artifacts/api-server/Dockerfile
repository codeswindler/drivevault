# syntax=docker/dockerfile:1.7
# DriveVault API. Build from the repository root:
#   docker build -f artifacts/api-server/Dockerfile -t drivevault/api .
# Multi-stage: the final image is distroless (no shell, no package manager) and runs as
# a non-root user. Configuration comes only from environment variables.

FROM node:24-bookworm-slim AS build
WORKDIR /src
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile --filter "@workspace/api-server..." \
 && pnpm --filter @workspace/api-server run build \
 && pnpm --filter @workspace/api-server deploy --prod --legacy /out \
 && cp -r artifacts/api-server/dist /out/dist

# Schema migration image (used as a Kubernetes init container): drizzle-kit push from the
# workspace, run as the unprivileged "node" user. Build with --target migrate.
FROM node:24-bookworm-slim AS migrate
COPY --from=build /src /src
WORKDIR /src/lib/db
USER 1000:1000
CMD ["node", "./node_modules/drizzle-kit/bin.cjs", "push", "--config", "./drizzle.config.ts", "--force"]

FROM gcr.io/distroless/nodejs24-debian13:nonroot
LABEL org.opencontainers.image.title="drivevault-api" \
      org.opencontainers.image.source="https://github.com/codeswindler/drivevault"
WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY --from=build --chown=nonroot:nonroot /out/node_modules ./node_modules
COPY --from=build --chown=nonroot:nonroot /out/package.json ./package.json
COPY --from=build --chown=nonroot:nonroot /out/dist ./dist
USER 65532:65532
EXPOSE 8080
CMD ["--enable-source-maps", "dist/index.mjs"]
