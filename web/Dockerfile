# PaintOps web UI image.
#   deps:    node_modules from package-lock.json (cached until the lock file changes)
#   dev:     the Vite dev server, used by docker-compose.dev.yml (`docker compose watch`)
#   build:   `npm run build` into dist/ (static files)
#   runtime: nginx serving dist/, no Node.js at all

FROM node:22-alpine AS deps
WORKDIR /web
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS dev
COPY . .
EXPOSE 5173
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]

FROM deps AS build
COPY . .
# Vite copies import.meta.env.VITE_* into the JavaScript at build time, so this is a
# build argument, not a runtime environment variable. The browser calls the API at
# VITE_API_BASE, so it must be an address the browser can reach (the host port).
# No secret is a VITE_ variable: everything in the bundle is public.
ARG VITE_API_BASE=http://localhost:8000
ENV VITE_API_BASE=$VITE_API_BASE
# The address people open the site at, for the picture shown when somebody shares it (optional).
ARG VITE_SITE_URL=
ENV VITE_SITE_URL=$VITE_SITE_URL
RUN npm run build && node scripts/compress.mjs

FROM nginx:1.29-alpine AS runtime
# Security fixes published since the base image was built (the pipeline scans for them).
RUN apk upgrade --no-cache
COPY --from=build /web/dist /usr/share/nginx/html
# Rendered into /etc/nginx/conf.d/default.conf at start, with PAINTOPS_API_KEY filled in.
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
EXPOSE 80
