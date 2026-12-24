FROM node:22-trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends gnucobol3 gcc libc6-dev libgmp-dev ca-certificates && rm -rf /var/lib/apt/lists/* && npm install -g pnpm@11.28.12
WORKDIR /opt/cobalt
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build:web && mkdir /state && chown node:node /state
ENV COBALT_HOME=/state CONTAINER_MODE=1 PORT=8787
USER node
EXPOSE 8787
HEALTHCHECK --interval=20s --timeout=8s --start-period=15s CMD node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","--import","tsx","scripts/projects.ts"]
