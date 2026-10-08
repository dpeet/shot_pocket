# Build context is the repo root (compose sets it) because the relay imports src/domain/crdt.ts.
FROM oven/bun:1
WORKDIR /app
COPY src/domain/ src/domain/
COPY server/ server/
EXPOSE 8787
CMD ["bun", "server/main.ts"]
