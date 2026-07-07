# React + TypeScript + MapLibre GL JS frontend. All dev/build/test happens
# through this image - there is no expectation of a local node/npm install.
# Build context is the repo root (matches docker-compose.yml's `context: ..`;
# unlike gcs_backend.Dockerfile, this one has no cross-repo dependency).
#
# Dev (hot-reload):
#   docker build -f docker/frontend.Dockerfile --target dev -t arch_nav_gcs/frontend:dev ..
#   docker run --rm -p 5173:5173 arch_nav_gcs/frontend:dev
#
# Production (static build served by nginx):
#   docker build -f docker/frontend.Dockerfile --target production -t arch_nav_gcs/frontend ..

FROM node:20-alpine AS base
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm install

FROM base AS dev
COPY frontend/. .
EXPOSE 5173
CMD ["npm", "run", "dev"]

FROM base AS build
COPY frontend/. .
RUN npm run build

FROM nginx:1.27-alpine AS production
COPY --from=build /app/dist /usr/share/nginx/html
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
