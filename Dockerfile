# The base images are fixed by digest: another version is another dependency, to be approved.
ARG NODE_IMAGE=node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e
ARG NGINX_IMAGE=nginx:1.30.9-alpine-slim@sha256:2192246648c6f5e77d39051cc572201eca0eb006a4bad0347eeab4768415b682

# The build does not depend on the architecture of the image that serves it.
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS build
WORKDIR /app
ENV NG_CLI_ANALYTICS=false
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY . .
RUN npm run build -- --configuration production

# Nothing here is of one organisation: the same image serves every installation.
FROM ${NGINX_IMAGE}
COPY --chmod=644 nginx.conf /etc/nginx/nginx.conf
COPY --chmod=755 --from=build /app/dist/tirocinio-smart-fe/browser /srv/app
# The image starts as root: this is needed. A number, so that Kubernetes can check it.
USER 101:101
EXPOSE 8080
# The requests in progress are ended before leaving.
STOPSIGNAL SIGQUIT
# Without the start-up script of the image, which writes in the configuration. Its default server
# is not active either: our nginx.conf does not include conf.d.
ENTRYPOINT []
CMD ["nginx", "-g", "daemon off;"]
