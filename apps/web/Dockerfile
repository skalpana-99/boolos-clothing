# The shop front end (Astro on Node). Build from the REPO ROOT:
#   docker build -f apps/web/Dockerfile --build-arg SITE_ORIGIN=https://shop.example.com .
# Railway builds this same file (see infra/ and tools/factory).
FROM node:24.22.1-bookworm-slim AS build
ENV ASTRO_TELEMETRY_DISABLED=1 CI=true
# pnpm comes from Corepack, pinned by version AND sha512 hash in package.json "packageManager" (build stage only).
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json .npmrc ./
COPY apps/web/package.json apps/web/
COPY packages/ports/package.json packages/ports/
COPY packages/site-config/package.json packages/site-config/
COPY packages/ui/package.json packages/ui/
RUN pnpm install --frozen-lockfile --filter "@surge/web..."
COPY packages ./packages
COPY apps/web ./apps/web
COPY site.config.json ./
# Sample product content (imported at build) and the demo's sample catalogue (MOCK_CATALOGUE, read at run time).
COPY sample-data ./sample-data
# The site's address is fixed at build time: Astro only trusts forwarded host headers for it.
ARG SITE_ORIGIN=http://127.0.0.1:4321
ENV SITE_ORIGIN=$SITE_ORIGIN
RUN pnpm --filter @surge/web build

FROM node:24.22.1-bookworm-slim
ENV NODE_ENV=production ASTRO_TELEMETRY_DISABLED=1 HOST=0.0.0.0 PORT=4321 SITE_CONFIG=/app/site.config.json
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY --from=build /app/apps/web/package.json ./apps/web/
COPY --from=build /app/site.config.json ./
COPY --from=build /app/sample-data ./sample-data
USER node
EXPOSE 4321
WORKDIR /app/apps/web
CMD ["node", "./dist/server/entry.mjs"]
