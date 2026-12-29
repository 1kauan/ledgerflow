FROM oven/bun:1.5.0 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts
COPY . .
RUN bun run lint && bun run typecheck && bun run build

FROM oven/bun:1.5.0 AS runtime
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --production --frozen-lockfile --ignore-scripts
COPY --from=build /app/dist ./dist
COPY server ./server
COPY migrations ./migrations
COPY scripts ./scripts
ENV HOST=0.0.0.0 PORT=3000 NODE_ENV=production
USER bun
EXPOSE 3000
CMD ["bun","server/main.ts"]
