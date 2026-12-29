FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS build
ARG ALPINE_MIRROR=https://mirrors.tuna.tsinghua.edu.cn/alpine
# Patch the Alpine tooling in the builder as well as the runtime layer.
RUN sed -i -e "s#https://dl-cdn.alpinelinux.org/alpine#${ALPINE_MIRROR}#g" -e "s#https://cdn.alpinelinux.org#${ALPINE_MIRROR}#g" /etc/apk/repositories && \
    apk update && apk upgrade --no-cache && rm -rf /var/cache/apk/*
WORKDIR /app
# Use a pinned native pnpm release instead of the base image's npm-bundled
# node-tar tooling, and remove npm before any project archive is processed.
RUN wget -qO /tmp/pnpm.tgz https://registry.npmjs.org/pnpm/-/pnpm-12.30.1.tgz && \
    echo "d097715d3b7b03933428fe0674dbcebd8feba73d08a05d9e0280138846b4aefecf56d8bf809fca0cd7e7362f28e16cb5fdd5fcd9effd5b44269da9895d4ac7a9  /tmp/pnpm.tgz" | sha512sum -c - && \
    mkdir -p /usr/local/lib/node_modules/pnpm && \
    tar -xzf /tmp/pnpm.tgz -C /usr/local/lib/node_modules/pnpm --strip-components=1 && \
    wget -qO /tmp/pnpm-exe.tgz https://registry.npmjs.org/@pnpm/exe.linux-x64-musl/-/exe.linux-x64-musl-12.30.1.tgz && \
    echo "2ec72e3072b66d72c1743645466b8dcfaa0dc455ed6dd0b1459e00e6bd201248408516b6f3d1f469d75059c592e7942b440fec719e2c6bf88515fc6a2e68f08f  /tmp/pnpm-exe.tgz" | sha512sum -c - && \
    mkdir -p /usr/local/lib/node_modules/pnpm/node_modules/@pnpm/exe.linux-x64-musl && \
    tar -xzf /tmp/pnpm-exe.tgz -C /usr/local/lib/node_modules/pnpm/node_modules/@pnpm/exe.linux-x64-musl --strip-components=1 && \
    node /usr/local/lib/node_modules/pnpm/install.js && \
    ln -s ../lib/node_modules/pnpm/pnpm /usr/local/bin/pnpm && \
    rm -rf /tmp/pnpm*.tgz /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
        /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack && \
    pnpm --version
RUN chown node:node /app
COPY --chown=node:node package*.json pnpm-lock.yaml pnpm-workspace.yaml ./
USER node
RUN pnpm install --frozen-lockfile
COPY --chown=node:node . .
RUN pnpm run typecheck && pnpm run build
FROM nginx:alpine@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8
ARG ALPINE_MIRROR=https://mirrors.tuna.tsinghua.edu.cn/alpine
# Upgrade all Alpine packages to pick up patched CVE fixes (CI Trivy scan requirement).
RUN sed -i -e "s#https://dl-cdn.alpinelinux.org/alpine#${ALPINE_MIRROR}#g" -e "s#https://cdn.alpinelinux.org#${ALPINE_MIRROR}#g" /etc/apk/repositories && \
    apk update && apk upgrade --no-cache && rm -rf /var/cache/apk/*
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
