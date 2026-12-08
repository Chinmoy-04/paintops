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
# Vite copies import.meta.env.VITE_* into the JavaScript at build time, so these are
# build arguments, not runtime environment variables. The browser calls the API at
# VITE_API_BASE, so it must be an address the browser can reach (the host port).
ARG VITE_API_BASE=http://localhost:8000
ARG VITE_PAINTOPS_KEY=paintops-dev-key
ENV VITE_API_BASE=$VITE_API_BASE \
    VITE_PAINTOPS_KEY=$VITE_PAINTOPS_KEY
RUN npm run build

FROM nginx:1.29-alpine AS runtime
COPY --from=build /web/dist /usr/share/nginx/html
EXPOSE 80
