# Lattice server image. The app needs no npm packages: the image is Node LTS
# (slim) plus the Lattice files, run as the unprivileged "node" user.
#
#   docker compose up -d                 # see docker-compose.yml
#   docker compose logs lattice          # prints the access link
#
# LATTICE_HOST=0.0.0.0 lets the server answer outside the container. Because
# of that, every request needs the access token (see README, Docker).
FROM node:24-bookworm-slim

LABEL org.opencontainers.image.title="Lattice" \
      org.opencontainers.image.description="Self-hosted OSINT and breach-exposure lookup workbench" \
      org.opencontainers.image.source="https://github.com/condusing/Lattice" \
      org.opencontainers.image.licenses="Apache-2.0 OR GPL-3.0-only" \
      org.opencontainers.image.vendor="the Lattice developers"

ENV NODE_ENV=production \
    PORT=3000 \
    LATTICE_HOST=0.0.0.0 \
    LATTICE_DATA_DIR=/data \
    LATTICE_SKIP_HOLEHE=1

WORKDIR /app
# Files are owned by root and read-only to the app user; only /data is writable.
COPY . /app
RUN mkdir -p /data && chown node:node /data && chmod 700 /data

USER node
VOLUME ["/data"]
EXPOSE 3000

# /health answers without the access token and only reports that the server is up.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "require('http').get({host:'127.0.0.1',port:process.env.PORT||3000,path:'/health',timeout:4000},r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1)).on('timeout',function(){this.destroy();process.exit(1)})"]

CMD ["node", "local-proxy.cjs"]
