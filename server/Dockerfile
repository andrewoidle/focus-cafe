# Focus Cafe's server. Build from the repository's root (the server shares two files with the bar app):
#   docker build -f server/Dockerfile -t focus-cafe-server .
#   docker run -p 8080:8080 -v focus-cafe-data:/data focus-cafe-server

FROM node:24-slim AS build
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
# better-sqlite3 ships prebuilt binaries; its compile-from-source fallback is not needed.
RUN npm ci --ignore-scripts
COPY bar-app/src/core/events.ts bar-app/src/core/wire.ts /app/bar-app/src/core/
# Only these two files of the bar app come along; they are ES modules, as in bar-app/package.json.
RUN echo '{"type":"module"}' > /app/bar-app/package.json
COPY server/tsconfig.json server/tsconfig.build.json ./
COPY server/src ./src
RUN npm run build && npm prune --omit=dev --ignore-scripts

FROM node:24-slim
ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0 \
    DATABASE_PATH=/data/table.db
WORKDIR /app
COPY --from=build /app/server/package.json ./
COPY --from=build /app/server/node_modules ./node_modules
COPY --from=build /app/server/dist ./dist
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/server/src/index.js"]
