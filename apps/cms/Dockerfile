# The CMS (Strapi 5). Build from the REPO ROOT:
#   docker build -f apps/cms/Dockerfile .
# Railway builds this same file (see infra/ and tools/factory).
FROM node:24.22.1-bookworm-slim AS build
ENV STRAPI_TELEMETRY_DISABLED=true NODE_ENV=production CI=true
# pnpm comes from Corepack, pinned by version AND sha512 hash in package.json "packageManager" (build stage only).
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json .npmrc ./
COPY apps/cms/package.json apps/cms/
RUN pnpm install --frozen-lockfile --prod=false --filter "@surge/cms..."
COPY apps/cms ./apps/cms
RUN pnpm --filter @surge/cms build

FROM node:24.22.1-bookworm-slim
ENV NODE_ENV=production STRAPI_TELEMETRY_DISABLED=true HOST=0.0.0.0 PORT=1337
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/apps/cms ./apps/cms
USER node
EXPOSE 1337
WORKDIR /app/apps/cms
CMD ["node", "/app/node_modules/@strapi/strapi/bin/strapi.js", "start"]
