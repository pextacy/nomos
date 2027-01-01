# Stage 1 downloads the lists from their publishers, so the converted copy is
# never stored in the repository.
# The digest pins the base image (Docker Hub, checked on 31 December 2026). To renew it:
# docker buildx imagetools inspect node:26-alpine
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS lists
WORKDIR /app
COPY package.json package-lock.json ./
# npm retries by itself; the publishers' servers sometimes need a second try as well.
RUN npm ci --fetch-retries=5
COPY src ./src
COPY lists/build.ts ./lists/build.ts
RUN for i in 1 2 3 4; do node lists/build.ts && exit 0; echo "List download $i failed"; sleep $((i * 10)); done; exit 1

# Stage 2 has no install step: src/ has no runtime dependencies and Node runs
# the TypeScript directly. cases/ never enters the image.
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33
ENV NODE_ENV=production PORT=8787
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY --from=lists /app/lists/data ./lists/data
USER node
EXPOSE 8787
# Indexing the lists takes 5 to 40 seconds, depending on the CPU. A screening can hold
# the thread for a moment, so one slow answer must not count as a dead service.
HEALTHCHECK --interval=30s --timeout=20s --start-period=180s --retries=4 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/health" || exit 1
# Node directly, not through npm, so that SIGTERM reaches it.
# The heap limit keeps the process within a 512 MB host.
CMD ["node", "--max-old-space-size=256", "src/serve.ts"]
