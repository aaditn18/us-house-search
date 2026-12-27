# The MCP server and its widget, as Fly.io runs it (see README.md, Deploy). Node 24 runs the TypeScript as it is.

# The widget bundle needs esbuild, a dev dependency, so it is built apart from the image that runs.
FROM node:24-slim AS widget
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run -s build:widget

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY src ./src
COPY --from=widget /app/dist ./dist
# The API cache lives on the volume fly.toml mounts at /data, so Snapshots and the request counter outlast a deploy.
ENV CACHE_DIR=/data/api
EXPOSE 8000
# shortcut: runs as root because a Fly volume mounts owned by root; upgrade with an entrypoint that chowns /data and
# drops to the node user, if the image ever runs beside other workloads.
CMD ["node", "src/server/main.ts"]
