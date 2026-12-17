FROM node:24-slim

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4173

WORKDIR /app

COPY --chown=node:node package.json /app/package.json
COPY --chown=node:node src /app/src
COPY --chown=node:node apps/server /app/apps/server
COPY --chown=node:node apps/web /app/apps/web

USER node

EXPOSE 4173

HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4173/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

CMD ["node", "apps/server/src/main.ts", "--host", "0.0.0.0", "--port", "4173"]
